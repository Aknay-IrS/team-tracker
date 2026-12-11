import "server-only";
import type { SourceAdapter, SourceConfig, SourceKind } from "./types";
import { createCsvAdapter } from "./sources/csv";
import { createJiraCloudAdapter, normalizeJiraSite } from "./sources/jira-cloud";
import { createTuleapAdapter, normalizeTuleapBase } from "./sources/tuleap";
import { rowSource } from "./files";

/** Builds the adapter for a source config. CSV adapters read the uploaded rows from the database. */
export async function getAdapter(config: SourceConfig): Promise<SourceAdapter> {
  switch (config.kind) {
    case "jira_cloud":
      return createJiraCloudAdapter(config);
    case "tuleap":
      return createTuleapAdapter(config);
    case "jira_csv":
    case "tuleap_csv":
    case "csv":
      return createCsvAdapter(config, await rowSource(config.fileId));
  }
}

/**
 * Identity of the source system, used with each item's source id to recognise
 * work that an earlier import already brought in.
 */
export function sourceIdentOf(config: SourceConfig): string {
  switch (config.kind) {
    case "jira_cloud":
      return `jira_cloud:${normalizeJiraSite(config.siteUrl)}`;
    case "tuleap":
      return `tuleap:${normalizeTuleapBase(config.baseUrl)}`;
    default:
      return config.kind;
  }
}

export const SOURCE_LABEL: Record<SourceKind, string> = {
  jira_cloud: "Jira",
  jira_csv: "Jira",
  tuleap: "Tuleap",
  tuleap_csv: "Tuleap",
  csv: "CSV",
};

export const SOURCE_TITLE: Record<SourceKind, string> = {
  jira_cloud: "Jira Cloud",
  jira_csv: "Jira file",
  tuleap: "Tuleap",
  tuleap_csv: "Tuleap file",
  csv: "Spreadsheet",
};
