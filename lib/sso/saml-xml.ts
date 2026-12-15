import "server-only";
import { DOMParser } from "@xmldom/xmldom";
import { parseIdpCerts } from "./certs";

/*
 * Safe XML handling for SAML: no DTDs or entities at all (xmldom never fetches
 * external resources, and documents declaring a DOCTYPE are refused outright,
 * which also rules out entity-expansion bombs), size caps, and parse errors
 * treated as failures. Used for the pre-checks on incoming responses and for
 * importing IdP metadata. Signature verification itself is node-saml's.
 */

export const NS = {
  protocol: "urn:oasis:names:tc:SAML:2.0:protocol",
  assertion: "urn:oasis:names:tc:SAML:2.0:assertion",
  metadata: "urn:oasis:names:tc:SAML:2.0:metadata",
  dsig: "http://www.w3.org/2000/09/xmldsig#",
} as const;

export const REDIRECT_BINDING = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect";
export const EMAIL_NAMEID_FORMAT = "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress";

/** RSA-SHA256 or stronger. SHA-1 (and HMAC) signatures are refused. */
export const ALLOWED_SIGNATURE_ALGS = new Set([
  "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
  "http://www.w3.org/2001/04/xmldsig-more#rsa-sha512",
  "http://www.w3.org/2007/05/xmldsig-more#sha256-rsa-MGF1",
]);
export const ALLOWED_DIGEST_ALGS = new Set([
  "http://www.w3.org/2001/04/xmlenc#sha256",
  "http://www.w3.org/2001/04/xmlenc#sha512",
]);

export function parseXml(xml: string, maxBytes: number): Document {
  if (Buffer.byteLength(xml, "utf8") > maxBytes) throw new Error("too_large");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("doctype");
  const fail = (msg: string) => {
    throw new Error(`parse: ${msg}`.slice(0, 200));
  };
  const doc = new DOMParser({ errorHandler: { warning: () => {}, error: fail, fatalError: fail } }).parseFromString(xml, "text/xml");
  if (!doc || !doc.documentElement) throw new Error("parse: empty");
  return doc as unknown as Document;
}

const byNs = (root: Document | Element, ns: string, local: string) => Array.from(root.getElementsByTagNameNS(ns, local));
const children = (el: Element, ns: string, local: string) =>
  Array.from(el.childNodes).filter((n): n is Element => n.nodeType === 1 && (n as Element).namespaceURI === ns && (n as Element).localName === local);

export type ResponseInspection =
  | { ok: true; inResponseTo: string | null; destination: string | null }
  | { ok: false; reason: string; unsupported?: boolean };

/**
 * Cheap structural checks on a SAML Response before signature validation.
 * Nothing read here is trusted for sign-in: the email always comes from the
 * assertion node-saml verified.
 */
export function inspectResponse(xml: string): ResponseInspection {
  let doc: Document;
  try {
    doc = parseXml(xml, 256 * 1024);
  } catch (err) {
    const m = err instanceof Error ? err.message : "";
    return { ok: false, reason: m === "doctype" ? "xml_doctype" : m === "too_large" ? "response_too_large" : "xml_invalid" };
  }
  const root = doc.documentElement;
  if (root.namespaceURI !== NS.protocol || root.localName !== "Response") return { ok: false, reason: "not_a_response" };
  if (byNs(doc, NS.assertion, "EncryptedAssertion").length) {
    // Decryption isn't implemented: the IdP must send assertions signed but not encrypted.
    return { ok: false, reason: "encrypted_assertion_not_supported", unsupported: true };
  }
  for (const m of byNs(doc, NS.dsig, "SignatureMethod")) {
    if (!ALLOWED_SIGNATURE_ALGS.has(m.getAttribute("Algorithm") ?? "")) return { ok: false, reason: "weak_signature_algorithm" };
  }
  for (const m of byNs(doc, NS.dsig, "DigestMethod")) {
    if (!ALLOWED_DIGEST_ALGS.has(m.getAttribute("Algorithm") ?? "")) return { ok: false, reason: "weak_digest_algorithm" };
  }
  return {
    ok: true,
    inResponseTo: root.getAttribute("InResponseTo") || null,
    destination: root.getAttribute("Destination") || null,
  };
}

export type IdpMetadata = {
  entityId: string;
  ssoUrl: string;
  certs: string[];
  wantsSignedRequests: boolean;
  /** Notes for the admin (e.g. extra certificates ignored). */
  notes: string[];
};

/** Reads an IdP's SAML metadata. Returns a user-safe error message on failure. */
export function parseIdpMetadata(xml: string): { ok: true; value: IdpMetadata } | { ok: false; error: string } {
  let doc: Document;
  try {
    doc = parseXml(xml, 1024 * 1024);
  } catch (err) {
    const m = err instanceof Error ? err.message : "";
    if (m === "too_large") return { ok: false, error: "That metadata is too large (over 1 MB)." };
    if (m === "doctype") return { ok: false, error: "Metadata with a DOCTYPE isn't accepted." };
    return { ok: false, error: "That isn't valid XML. Paste the whole metadata document." };
  }
  const entities = byNs(doc, NS.metadata, "EntityDescriptor").filter((e) => children(e, NS.metadata, "IDPSSODescriptor").length);
  if (!entities.length) return { ok: false, error: "No identity provider (IDPSSODescriptor) found in that metadata." };
  if (entities.length > 1) {
    return { ok: false, error: "That metadata lists several identity providers. Use the metadata of your own provider only." };
  }
  const entity = entities[0];
  const idp = children(entity, NS.metadata, "IDPSSODescriptor")[0];
  const entityId = (entity.getAttribute("entityID") ?? "").trim();
  if (!entityId) return { ok: false, error: "The metadata has no entityID." };
  const sso = children(idp, NS.metadata, "SingleSignOnService").find((s) => s.getAttribute("Binding") === REDIRECT_BINDING);
  if (!sso) return { ok: false, error: "The identity provider doesn't offer the HTTP-Redirect sign-in binding, which this app uses." };
  const ssoUrl = (sso.getAttribute("Location") ?? "").trim();

  const notes: string[] = [];
  const bodies: string[] = [];
  for (const kd of children(idp, NS.metadata, "KeyDescriptor")) {
    const use = kd.getAttribute("use");
    if (use && use !== "signing") continue;
    for (const c of byNs(kd, NS.dsig, "X509Certificate")) {
      const b = (c.textContent ?? "").replace(/\s+/g, "");
      if (b && !bodies.includes(b)) bodies.push(b);
    }
  }
  if (!bodies.length) return { ok: false, error: "The metadata has no signing certificate." };
  if (bodies.length > 2) notes.push(`The metadata has ${bodies.length} signing certificates; the first two were used.`);
  const parsed = parseIdpCerts(bodies.slice(0, 2).map((b) => `-----BEGIN CERTIFICATE-----\n${b}\n-----END CERTIFICATE-----`).join("\n"));
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return {
    ok: true,
    value: {
      entityId: entityId.slice(0, 500),
      ssoUrl: ssoUrl.slice(0, 2000),
      certs: parsed.certs,
      wantsSignedRequests: idp.getAttribute("WantAuthnRequestsSigned") === "true",
      notes,
    },
  };
}
