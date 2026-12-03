import type { AgentAppearance } from "./look";
import { encodeRecipe, PORTRAIT_MARK, type PersonRecipe } from "./personEngine.js";

export type CommandOssMemberKey =
  | "usr_daniel"
  | "usr_tyr"
  | "usr_harry"
  | "usr_nikola"
  | "usr_uy"
  | "usr_ben"
  | "usr_hulk"
  | "usr_rowan"
  | "usr_ikaris"
  | "usr_toan"
  | "usr_henry"
  | "usr_guest";

export interface MemberProfileMeta {
  recipe: Partial<PersonRecipe>;
  portraitUrl: string;
  handle: string;
  statusLine: string;
  presence: "online" | "away" | "busy" | "offline";
  department: string;
  agentStyle: "simple" | "technical";
  cardBg: string;
  location: string;
}

const makePortrait = (recipe: Partial<PersonRecipe>): string =>
  `/pixel-portrait${PORTRAIT_MARK}${encodeRecipe(recipe)}`;

export const MEMBER_META: Record<string, MemberProfileMeta> = {
  usr_daniel: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "side",
      hairColor: "black",
      glasses: "square",
      clothes: "jacket",
      clothesColor: "navy",
      mood: "calm",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "side",
      hairColor: "black",
      glasses: "square",
      clothes: "jacket",
      clothesColor: "navy",
      mood: "calm",
      bg: "indigo",
    }),
    handle: "@daniel",
    statusLine: "Head of Dopa · Customer Zero",
    presence: "online",
    department: "Release & Operations",
    agentStyle: "simple",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_tyr: {
    recipe: {
      build: "m",
      skin: "s3",
      hair: "undercut",
      hairColor: "black",
      glasses: "square",
      clothes: "tee",
      clothesColor: "blue",
      mood: "smile",
      bg: "sky",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s3",
      hair: "undercut",
      hairColor: "black",
      glasses: "square",
      clothes: "tee",
      clothesColor: "blue",
      mood: "smile",
      bg: "sky",
    }),
    handle: "@tyr",
    statusLine: "Marketing, BD & partner ops",
    presence: "online",
    department: "Release & Operations",
    agentStyle: "simple",
    cardBg: "#6c7bc0",
    location: "Singapore",
  },
  usr_harry: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "quiff",
      hairColor: "black",
      glasses: "square",
      clothes: "hoodie",
      clothesColor: "black",
      mood: "smile",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "quiff",
      hairColor: "black",
      glasses: "square",
      clothes: "hoodie",
      clothesColor: "black",
      mood: "smile",
      bg: "indigo",
    }),
    handle: "@harry",
    statusLine: "Software Engineer at Dopa",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_nikola: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "short",
      hairColor: "black",
      glasses: "shades",
      extra: "beanie",
      neck: "necklace",
      clothes: "jacket",
      clothesColor: "black",
      mood: "calm",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "short",
      hairColor: "black",
      glasses: "shades",
      extra: "beanie",
      neck: "necklace",
      clothes: "jacket",
      clothesColor: "black",
      mood: "calm",
      bg: "indigo",
    }),
    handle: "@nikola",
    statusLine: "Post-quantum vault & connector auth",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_uy: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "side",
      hairColor: "black",
      glasses: "square",
      clothes: "shirt",
      clothesColor: "white",
      mood: "grin",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "side",
      hairColor: "black",
      glasses: "square",
      clothes: "shirt",
      clothesColor: "white",
      mood: "grin",
      bg: "indigo",
    }),
    handle: "@uy",
    statusLine: "Durable runtime & SSE event streams",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_ben: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "short",
      hairColor: "black",
      glasses: "square",
      clothes: "tee",
      clothesColor: "black",
      mood: "smile",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "short",
      hairColor: "black",
      glasses: "square",
      clothes: "tee",
      clothesColor: "black",
      mood: "smile",
      bg: "indigo",
    }),
    handle: "@ben",
    statusLine: "Browser verification & QA gates",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_hulk: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "crew",
      hairColor: "black",
      glasses: "none",
      clothes: "overall",
      clothesColor: "navy",
      mood: "smile",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "crew",
      hairColor: "black",
      glasses: "none",
      clothes: "overall",
      clothesColor: "navy",
      mood: "smile",
      bg: "indigo",
    }),
    handle: "@hulk",
    statusLine: "Connected Mac runner & build tools",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Da Nang",
  },
  usr_rowan: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "wavy",
      hairColor: "black",
      glasses: "round",
      clothes: "blazer",
      clothesColor: "black",
      mood: "calm",
      bg: "sky",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "wavy",
      hairColor: "black",
      glasses: "round",
      clothes: "blazer",
      clothesColor: "black",
      mood: "calm",
      bg: "sky",
    }),
    handle: "@rowan",
    statusLine: "zroute.ai multi-model gateway",
    presence: "away",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_ikaris: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "quiff",
      hairColor: "black",
      glasses: "none",
      clothes: "suit",
      clothesColor: "navy",
      mood: "smile",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "quiff",
      hairColor: "black",
      glasses: "none",
      clothes: "suit",
      clothesColor: "navy",
      mood: "smile",
      bg: "indigo",
    }),
    handle: "@ikaris",
    statusLine: "Workspace tools and exports",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_toan: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "short",
      hairColor: "black",
      glasses: "none",
      extra: "cap",
      clothes: "tee",
      clothesColor: "gray",
      mood: "grin",
      bg: "sky",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "short",
      hairColor: "black",
      glasses: "none",
      extra: "cap",
      clothes: "tee",
      clothesColor: "gray",
      mood: "grin",
      bg: "sky",
    }),
    handle: "@toan",
    statusLine: "Slack & Telegram channel adapters",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_henry: {
    recipe: {
      build: "m",
      skin: "s2",
      hair: "spiky",
      hairColor: "black",
      glasses: "none",
      clothes: "polo",
      clothesColor: "white",
      mood: "smile",
      bg: "indigo",
    },
    portraitUrl: makePortrait({
      build: "m",
      skin: "s2",
      hair: "spiky",
      hairColor: "black",
      glasses: "none",
      clothes: "polo",
      clothesColor: "white",
      mood: "smile",
      bg: "indigo",
    }),
    handle: "@henry",
    statusLine: "Tech Lead · Architecture & sign-offs",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Ho Chi Minh City",
  },
  usr_guest: {
    recipe: {
      build: "f",
      skin: "s3",
      hair: "medium",
      hairColor: "brown",
      glasses: "gold",
      clothes: "blazer",
      clothesColor: "green",
      mood: "smile",
      bg: "amber",
    },
    portraitUrl: makePortrait({
      build: "f",
      skin: "s3",
      hair: "medium",
      hairColor: "brown",
      glasses: "gold",
      clothes: "blazer",
      clothesColor: "green",
      mood: "smile",
      bg: "amber",
    }),
    handle: "@partner-guest",
    statusLine: "External partner · shared room only",
    presence: "away",
    department: "External Collaborator",
    agentStyle: "simple",
    cardBg: "#b98a4a",
    location: "Remote Partner",
  },
};

export interface AgentMeta {
  handle: string;
  name: string;
  appearance: AgentAppearance;
  department: "Engineering & QA" | "Release & Operations" | "Companion";
  ownerId: string;
  ownerName: string;
  backupId: string;
  backupName: string;
  statusText: string;
  busy: boolean;
  waitingOnUser: boolean;
  monthlyBudgetUsd: number;
  monthSpendUsd: number;
  instructions: string;
  skills: string[];
}

export const AGENT_META: Record<string, AgentMeta> = {
  "@ada": {
    handle: "@ada",
    name: "Ada",
    appearance: { color: "violet", eyes: "happy", accessory: "headphones" },
    department: "Engineering & QA",
    ownerId: "usr_henry",
    ownerName: "Henry Nguyen",
    backupId: "usr_harry",
    backupName: "Harry Phan",
    statusText: "PR #421 ready · Sign-in tests passing",
    busy: false,
    waitingOnUser: false,
    monthlyBudgetUsd: 40,
    monthSpendUsd: 18.4,
    instructions:
      "Fix product bugs, run test suites on your paired Mac Studio, and prepare clean pull requests.",
    skills: ["signin-test-guard", "mac-runner-exec"],
  },
  "@theo": {
    handle: "@theo",
    name: "Theo",
    appearance: { color: "amber", eyes: "wide", accessory: "cap" },
    department: "Engineering & QA",
    ownerId: "usr_ben",
    ownerName: "Ben Ha",
    backupId: "usr_uy",
    backupName: "Uy Le",
    statusText: "Desktop & iPhone checks passed",
    busy: false,
    waitingOnUser: false,
    monthlyBudgetUsd: 25,
    monthSpendUsd: 11.2,
    instructions:
      "Check live pages on desktop and phone sizes, verify layouts, and file clear bug reports with screenshots.",
    skills: ["screen-check-gate", "browser-verify"],
  },
  "@lia": {
    handle: "@lia",
    name: "Lia",
    appearance: { color: "rose", eyes: "round", accessory: "crown" },
    department: "Release & Operations",
    ownerId: "usr_harry",
    ownerName: "Harry Phan",
    backupId: "usr_daniel",
    backupName: "Daniel Lam",
    statusText: "Waiting to approve v2.4.0",
    busy: false,
    waitingOnUser: true,
    monthlyBudgetUsd: 30,
    monthSpendUsd: 9.8,
    instructions:
      "Prepare daily release summaries and pause every live publish behind a plain Hold-to-Approve card.",
    skills: ["release-checklist", "approval-gate"],
  },
  "@astra": {
    handle: "@astra",
    name: "Astra",
    appearance: { color: "green", eyes: "dots", accessory: "antenna" },
    department: "Release & Operations",
    ownerId: "usr_tyr",
    ownerName: "Tyr",
    backupId: "usr_daniel",
    backupName: "Daniel Lam",
    statusText: "Checking vendor renewals",
    busy: false,
    waitingOnUser: false,
    monthlyBudgetUsd: 30,
    monthSpendUsd: 6.1,
    instructions:
      "Check Google Drive renewals, draft Gmail summaries for approval, and keep private room notes separate.",
    skills: ["vendor-renewal-check"],
  },
  "@lodi": {
    handle: "@lodi",
    name: "Lodi",
    appearance: { color: "sky", eyes: "round", accessory: "none" },
    department: "Companion",
    ownerId: "usr_harry",
    ownerName: "Harry Phan",
    backupId: "usr_daniel",
    backupName: "Daniel Lam",
    statusText: "Ready beside you across every room",
    busy: false,
    waitingOnUser: false,
    monthlyBudgetUsd: 20,
    monthSpendUsd: 2.3,
    instructions:
      "Your workspace right hand. Route tasks smoothly between @ada, @theo, @lia, and @astra.",
    skills: ["code-check-guard", "release-checklist", "vendor-renewal-check"],
  },
};

export interface DepartmentSpec {
  id: string;
  name: string;
  color: "violet" | "green";
  leadId: string;
  backupId: string;
  agentHandles: string[];
  summary: string;
}

export const DEPARTMENTS: DepartmentSpec[] = [
  {
    id: "dept_eng_qa",
    name: "Engineering & QA",
    color: "violet",
    leadId: "usr_henry",
    backupId: "usr_harry",
    agentHandles: ["@ada", "@theo"],
    summary: "Code changes, browser checks across screen sizes, and connected Mac tasks.",
  },
  {
    id: "dept_rel_ops",
    name: "Release & Operations",
    color: "green",
    leadId: "usr_daniel",
    backupId: "usr_tyr",
    agentHandles: ["@lia", "@astra"],
    summary: "Release approvals, customer updates, and operations workflows.",
  },
];

export function memberMetaOf(memberId: string, name?: string): MemberProfileMeta {
  const found = MEMBER_META[memberId];
  if (found) return found;
  const slug = (name ?? "teammate").toLowerCase().replace(/[^a-z0-9]+/g, "");
  return {
    recipe: { build: "m", skin: "s2", hair: "short", clothes: "tee", clothesColor: "blue", mood: "smile", bg: "indigo" },
    portraitUrl: makePortrait({ build: "m", skin: "s2", hair: "short", bg: "indigo" }),
    handle: `@${slug || "member"}`,
    statusLine: "Dopa workspace member",
    presence: "online",
    department: "Engineering & QA",
    agentStyle: "technical",
    cardBg: "#6c7bc0",
    location: "Remote",
  };
}

export function agentMetaOf(handle: string): AgentMeta {
  const normalized = handle.startsWith("@") ? handle.toLowerCase() : `@${handle.toLowerCase()}`;
  return (
    AGENT_META[normalized] ?? {
      handle: normalized,
      name: normalized.replace(/^@/, "").replace(/^./, (c) => c.toUpperCase()),
      appearance: { color: "sky", eyes: "round", accessory: "none" },
      department: "Engineering & QA",
      ownerId: "usr_harry",
      ownerName: "Harry Phan",
      backupId: "usr_henry",
      backupName: "Henry Nguyen",
      statusText: "Standing by",
      busy: false,
      waitingOnUser: false,
      monthlyBudgetUsd: 25,
      monthSpendUsd: 4.5,
      instructions: "AI teammate following your Dopa workspace safety rules.",
      skills: ["action-history-check"],
    }
  );
}
