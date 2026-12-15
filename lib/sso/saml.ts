import "server-only";
import { cookies } from "next/headers";
import {
  generateServiceProviderMetadata,
  SAML,
  SamlStatusError,
  ValidateInResponseTo,
  type CacheProvider,
  type Profile,
} from "@node-saml/node-saml";
import { decrypt, encrypt } from "../crypto";
import { hit, ipAllowed } from "../rate-limit";
import { isProd, loadSsoConfig, resolveSaml, samlAcsUrl, samlEntityId } from "./config";
import { deny, loginError, safeNext, signInByEmail } from "./flow";
import { newRandom, safeEqualStr } from "./oidc";
import { EMAIL_NAMEID_FORMAT, inspectResponse } from "./saml-xml";
import type { StoredSaml } from "./types";

/*
 * SAML 2.0 Web Browser SSO, SP-initiated only:
 *   GET  /api/auth/saml/login  → AuthnRequest (HTTP-Redirect binding, optionally signed)
 *   POST /api/auth/saml/acs    ← Response (HTTP-POST binding)
 *
 * Every response must answer a request we made: its InResponseTo has to match
 * the request ID kept in an encrypted, HttpOnly flow cookie, and each request
 * ID is accepted once (server-side record). Unsolicited (IdP-initiated)
 * responses are refused. node-saml verifies the XML signature with the
 * configured IdP certificate(s) only (never a key embedded in the message),
 * and the assertion itself must be signed (a signature on the Response alone
 * isn't enough). The email is read from the assertion node-saml returns as
 * verified, never from the raw XML. On top of node-saml's checks (issuer,
 * audience, NotBefore / NotOnOrAfter with 60 s skew, assertion age, replayed
 * assertion IDs), this module requires:
 *   - signature and digest algorithms SHA-256 or stronger (no SHA-1),
 *   - no encrypted assertions (not supported; refused with a clear reason),
 *   - a bearer SubjectConfirmation whose Recipient is our ACS URL and whose
 *     InResponseTo is our request ID,
 *   - the Response's Destination, when present, to be our ACS URL.
 */

// SameSite=None: the identity provider returns the user with a cross-site
// POST, on which Lax cookies aren't sent. HttpOnly, Secure, 10 minutes.
const FLOW_COOKIE = isProd ? "__Host-tt_saml" : "tt_saml";
const FLOW_CTX = "saml-flow";
const FLOW_TTL_MS = 10 * 60_000;
const SKEW_MS = 60_000;
const MAX_RESPONSE_B64 = 400 * 1024;

type SamlFlow = { rid: string; rs: string; next: string; at: string; exp: number };

/** A request-ID cache scoped to one flow; assertion IDs go to the server-side store. */
function flowCache(flow?: { rid: string; at: string }, onSave?: (id: string, at: string) => void): CacheProvider {
  let consumed = false;
  const value = (key: string) => (flow && !consumed && key === flow.rid ? flow.at : null);
  return {
    async saveAsync(key, v) {
      onSave?.(key, v);
      return { value: v, createdAt: Date.now() };
    },
    async getAsync(key) {
      return value(key);
    },
    async removeAsync(key) {
      if (flow && key === flow.rid) consumed = true;
      return null;
    },
    async consumeAsync(key) {
      const v = value(key);
      if (v) consumed = true;
      return v;
    },
    // Replay protection: each assertion ID is remembered (rate_limits table)
    // until the assertion would expire anyway.
    async saveIfAbsentAsync(key, _v, expiresAtMs) {
      return hit("saml-assertion", key, 1, Math.max(1_000, expiresAtMs - Date.now()));
    },
  };
}

function buildSaml(s: StoredSaml, origin: string | undefined, cache: CacheProvider): SAML {
  return new SAML({
    entryPoint: s.idpSsoUrl,
    issuer: samlEntityId(origin),
    audience: samlEntityId(origin),
    callbackUrl: samlAcsUrl(origin),
    idpCert: s.idpCerts,
    idpIssuer: s.idpEntityId,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: FLOW_TTL_MS,
    rejectReplayedAssertions: true,
    acceptedClockSkewMs: SKEW_MS,
    maxAssertionAgeMs: FLOW_TTL_MS,
    cacheProvider: cache,
    identifierFormat: s.emailAttribute ? null : EMAIL_NAMEID_FORMAT,
    // ADFS with Windows sign-in and many others reject PasswordProtectedTransport-only requests.
    disableRequestedAuthnContext: true,
    authnRequestBinding: "HTTP-Redirect",
    signatureAlgorithm: "sha256",
    digestAlgorithm: "sha256",
    ...(s.signRequests && s.spKey && s.spCert ? { privateKey: s.spKey, publicCert: s.spCert } : {}),
  });
}

/** GET /api/auth/saml/login: returns the IdP URL to redirect to (or a /login error path). */
export async function startSaml(next: string | null, origin: string): Promise<string> {
  const s = await resolveSaml();
  if (!s) return loginError("unavailable", "saml");
  let rid = "";
  let at = "";
  const rs = newRandom();
  let url: string;
  try {
    const saml = buildSaml(
      s,
      origin,
      flowCache(undefined, (id, instant) => {
        rid = id;
        at = instant;
      }),
    );
    url = await saml.getAuthorizeUrlAsync(rs, {});
  } catch (err) {
    console.error("[sso] saml start failed:", err instanceof Error ? err.message : err);
    return loginError("unavailable", "saml");
  }
  if (!rid) return loginError("unavailable", "saml");
  const flow: SamlFlow = { rid, rs, next: safeNext(next), at, exp: Date.now() + FLOW_TTL_MS };
  (await cookies()).set(FLOW_COOKIE, encrypt(JSON.stringify(flow), FLOW_CTX), {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/",
    maxAge: FLOW_TTL_MS / 1000,
  });
  return url;
}

const BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer";

function sameUrl(a: string, b: string) {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

type X = { $?: Record<string, string>; _?: string; [k: string]: unknown };
const arr = (v: unknown): X[] => (Array.isArray(v) ? (v as X[]) : []);

/**
 * SAML profiles §4.1.4.2–3 on the verified assertion: a bearer confirmation for
 * our ACS, answering our request, still valid. Returns a reason or null.
 */
function checkBearer(profile: Profile, acs: string, rid: string): string | null {
  const assertion = (profile.getAssertion?.() as { Assertion?: X } | undefined)?.Assertion;
  if (!assertion) return "no_verified_assertion";
  const now = Date.now();
  const confirmations = arr(arr(assertion.Subject)[0]?.SubjectConfirmation).filter((c) => c.$?.Method === BEARER);
  if (!confirmations.length) return "no_bearer_confirmation";
  let sawRecipient = false;
  for (const c of confirmations) {
    const d = arr(c.SubjectConfirmationData)[0]?.$ ?? {};
    if (!d.Recipient || !sameUrl(d.Recipient, acs)) continue;
    sawRecipient = true;
    if (d.InResponseTo !== rid) continue;
    const until = Date.parse(d.NotOnOrAfter ?? "");
    if (!Number.isFinite(until) || now - SKEW_MS >= until) continue;
    if (d.NotBefore && Date.parse(d.NotBefore) > now + SKEW_MS) continue;
    return null;
  }
  return sawRecipient ? "bearer_confirmation_invalid" : "wrong_recipient";
}

const EMAILISH = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_EMAIL_ATTRS = [
  "email",
  "mail",
  "emailaddress",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
  "urn:oid:0.9.2342.19200300.100.1.3",
  "http://schemas.xmlsoap.org/claims/emailaddress",
  "user.email",
];

/** The email from the verified profile: NameID (emailAddress format) or an attribute. */
function samlEmail(s: StoredSaml, profile: Profile): { email: string } | { reason: string } {
  const attrs = (profile.attributes ?? {}) as Record<string, unknown>;
  const one = (v: unknown): string | null => {
    const vals = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase());
    const uniq = [...new Set(vals)];
    return uniq.length === 1 ? uniq[0] : uniq.length > 1 ? "" : null; // "" = several different values
  };
  const lookup = (name: string): string | null => {
    if (Object.prototype.hasOwnProperty.call(attrs, name)) return one(attrs[name]);
    const key = Object.keys(attrs).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? one(attrs[key]) : null;
  };
  let raw: string | null = null;
  if (s.emailAttribute) {
    raw = lookup(s.emailAttribute);
  } else if (profile.nameIDFormat === EMAIL_NAMEID_FORMAT && typeof profile.nameID === "string") {
    raw = profile.nameID.trim().toLowerCase();
  } else {
    for (const name of DEFAULT_EMAIL_ATTRS) {
      raw = lookup(name);
      if (raw !== null) break;
    }
  }
  if (raw === "") return { reason: "ambiguous_email" };
  if (!raw || !EMAILISH.test(raw)) return { reason: "no_email" };
  const domain = raw.slice(raw.lastIndexOf("@") + 1);
  if (!s.allowedDomains.includes(domain)) return { reason: "domain_not_allowed" };
  return { email: raw };
}

/** Maps node-saml's error messages to short audit reason codes. */
function reasonFor(err: unknown): string {
  if (err instanceof SamlStatusError) {
    const m = /returned (\w+) error: (\w+)/.exec(err.message);
    return `idp_status_${m ? (m[2] !== "unspecified" ? m[2] : m[1]) : "error"}`.slice(0, 40);
  }
  const m = err instanceof Error ? err.message : "";
  if (/multiple assertions/i.test(m)) return "multiple_assertions";
  if (/more than one element|does not refer to its parent|same-document reference|Too many signatures|too many transforms/i.test(m)) {
    return "signature_wrapping";
  }
  if (/already been received/i.test(m)) return "assertion_replayed";
  if (/signature/i.test(m)) return "bad_signature";
  if (/InResponseTo/i.test(m)) return "bad_in_response_to";
  if (/not yet valid/i.test(m)) return "not_yet_valid";
  if (/expired|too old/i.test(m)) return "assertion_expired";
  if (/audience/i.test(m)) return "wrong_audience";
  if (/issuer/i.test(m)) return "wrong_issuer";
  if (/subject confirmation/i.test(m)) return "no_valid_subject_confirmation";
  if (/Missing SAML assertion/i.test(m)) return "no_assertion";
  return "invalid_response";
}

/** POST /api/auth/saml/acs. Returns where to redirect. */
export async function finishSaml(form: FormData, origin: string): Promise<string> {
  const jar = await cookies();
  const raw = jar.get(FLOW_COOKIE)?.value;
  jar.set(FLOW_COOKIE, "", { httpOnly: true, secure: true, sameSite: "none", path: "/", maxAge: 0 }); // one attempt per flow

  if (!(await ipAllowed("sso"))) return loginError("rate", "saml");

  const samlResponse = form.get("SAMLResponse");
  const relayState = form.get("RelayState");
  if (typeof samlResponse !== "string" || !samlResponse || samlResponse.length > MAX_RESPONSE_B64) {
    return deny("saml", "no_response", null);
  }

  let flow: SamlFlow | null = null;
  if (raw) {
    try {
      flow = JSON.parse(decrypt(raw, FLOW_CTX)) as SamlFlow;
    } catch {
      flow = null;
    }
  }
  if (typeof relayState !== "string" || !relayState) {
    // IdP-initiated (unsolicited) sign-in isn't accepted: there's no request to tie it to.
    return deny("saml", flow ? "no_relay_state" : "unsolicited", null, "expired");
  }
  if (!flow || flow.exp < Date.now() || !safeEqualStr(relayState, flow.rs)) {
    return deny("saml", flow ? "relay_state_mismatch" : "no_flow", null, "expired");
  }

  const xml = Buffer.from(samlResponse, "base64").toString("utf8");
  const inspected = inspectResponse(xml);
  if (!inspected.ok) return deny("saml", inspected.reason, null, inspected.unsupported ? "unavailable" : "denied");
  if (!inspected.inResponseTo) return deny("saml", "unsolicited", null);
  if (!safeEqualStr(inspected.inResponseTo, flow.rid)) return deny("saml", "bad_in_response_to", null);
  const acs = samlAcsUrl(origin);
  if (inspected.destination && !sameUrl(inspected.destination, acs)) return deny("saml", "wrong_destination", null);

  // Server-side one-time use of the request ID (a captured POST + cookie can't be replayed).
  if (!(await hit("saml-request", flow.rid, 1, 15 * 60_000))) return deny("saml", "request_replayed", null, "expired");

  const s = await resolveSaml();
  if (!s) return loginError("unavailable", "saml");

  let profile: Profile | null;
  try {
    ({ profile } = await buildSaml(s, origin, flowCache(flow)).validatePostResponseAsync({ SAMLResponse: samlResponse }));
  } catch (err) {
    const reason = reasonFor(err);
    if (reason === "invalid_response") console.error("[sso] saml response rejected:", err instanceof Error ? err.message.slice(0, 200) : err);
    return deny("saml", reason, null);
  }
  if (!profile) return deny("saml", "no_assertion", null);
  if (profile.issuer !== s.idpEntityId) return deny("saml", "wrong_issuer", null);
  const bearer = checkBearer(profile, acs, flow.rid);
  if (bearer) return deny("saml", bearer, null);

  const e = samlEmail(s, profile);
  if ("reason" in e) return deny("saml", e.reason, null);
  return signInByEmail("saml", e.email, flow.next);
}

/** This app's SP metadata (XML). Includes the signing certificate when requests are signed. */
export async function spMetadataXml(origin?: string): Promise<string> {
  const s = (await loadSsoConfig()).saml;
  const signing = !!(s?.signRequests && s.spKey && s.spCert);
  return generateServiceProviderMetadata({
    issuer: samlEntityId(origin),
    callbackUrl: samlAcsUrl(origin),
    identifierFormat: EMAIL_NAMEID_FORMAT,
    wantAssertionsSigned: true,
    ...(signing ? { privateKey: s!.spKey, publicCerts: s!.spCert, signatureAlgorithm: "sha256" as const, digestAlgorithm: "sha256" } : {}),
  });
}
