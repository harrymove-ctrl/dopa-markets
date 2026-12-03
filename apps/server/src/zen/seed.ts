import type { BlobStore, KeyWrapper } from "@agenteschat/adapters";
import { and, type Database, ensureMessagePartitions, eq, schema, sql } from "@agenteschat/db";
import {
  addChannelMember,
  createAgent,
  createCredential,
  createDefaultRoles,
  createOrganization,
  recordAudit,
  setAgentAppearance,
} from "@agenteschat/engine";
import { hashCanonical, sha256Hex } from "./crypto";
import { ZEN_DEMO_KEY_PREFIX } from "./demo-provider";
import { ensureEthGlobalDiscordChannels, ETHGLOBAL_ORG_CONTEXT } from "./ethglobal-channels";
import { appendZenReceipt, ensureZenDecisionsSeeded, ensureZenTables, upsertPqEntity } from "./ledger";
import { ensureZenShowcaseSeeded } from "./showcase-seed";

export interface DemoPersonaInfo {
  id: string;
  name: string;
  email: string;
  roleBadge: string;
  epicFocus: string;
  handle: string;
}

interface PortraitSpec {
  build?: "m" | "f";
  skin?: "s1" | "s2" | "s3" | "s4" | "s5" | "s6";
  hair?: string;
  hairColor?: string;
  beard?: string;
  glasses?: "none" | "round" | "square" | "gold" | "tinted" | "shades";
  extra?:
    | "none"
    | "headband"
    | "bandana"
    | "bow"
    | "flower"
    | "headphones"
    | "cap"
    | "beanie"
    | "hat"
    | "crown"
    | "scarf";
  ear?: string;
  neck?: "none" | "necklace" | "pearls" | "choker" | "bowtie" | "muffler";
  lips?: string;
  shadow?: string;
  blush?: "soft" | "strong" | "none";
  mark?: string;
  eyes?: "dark" | "brown" | "blue" | "green" | "gray";
  clothes?:
    | "tee"
    | "vneck"
    | "tank"
    | "shirt"
    | "suit"
    | "blazer"
    | "jacket"
    | "hoodie"
    | "turtle"
    | "overall"
    | "polo"
    | "dress";
  clothesColor?: "navy" | "black" | "white" | "gray" | "wine" | "green" | "mustard" | "blue" | "pink";
  mood?: "smile" | "grin" | "laugh" | "calm" | "wink" | "wow";
  bg?: "sky" | "indigo" | "violet" | "rose" | "amber" | "green" | "teal" | "graphite";
}

/** Encodes a 32x32 pixel portrait recipe in exact `@agenteschat/ui` FIELDS order (`#px=1....`). */
function portraitUrl(spec: PortraitSpec): string {
  const fields = [
    spec.build ?? "m",
    spec.skin ?? "s2",
    spec.hair ?? "short",
    spec.hairColor ?? "black",
    spec.beard ?? "none",
    spec.glasses ?? "none",
    spec.extra ?? "none",
    spec.ear ?? "none",
    spec.neck ?? "none",
    spec.lips ?? "none",
    spec.shadow ?? "none",
    spec.blush ?? "none",
    spec.mark ?? "none",
    spec.eyes ?? "dark",
    spec.clothes ?? "tee",
    spec.clothesColor ?? "navy",
    spec.mood ?? "smile",
    spec.bg ?? "indigo",
  ];
  return `#px=1.${fields.join(".")}`;
}

export type CommandOssTitle = "Head of CommandOSS" | "Marketing & BD Lead" | "Software Engineer" | "External Guest";

export interface SeededMemberSpec {
  id: string;
  name: string;
  email: string;
  handle: string;
  title: CommandOssTitle;
  image: string;
  style: "technical" | "simple";
  emoji: string;
  status: string;
}

/** Real CommandOSS team roster matching https://commandoss.com/ plus Harry Phan (Software Engineer) and External Guest (F2.8). */
export const COMMANDOSS_TEAM_ROSTER: SeededMemberSpec[] = [
  {
    id: "user_zen_daniel",
    name: "Daniel Lam",
    email: "daniel.lam@commandoss.com",
    handle: "daniel",
    title: "Head of CommandOSS",
    image: portraitUrl({
      skin: "s2",
      hair: "side",
      glasses: "square",
      clothes: "jacket",
      clothesColor: "navy",
      mood: "calm",
      bg: "indigo",
    }),
    style: "simple",
    emoji: "",
    status: "Head of CommandOSS",
  },
  {
    id: "user_zen_tyr",
    name: "Tyr",
    email: "tyr@commandoss.com",
    handle: "tyr",
    title: "Marketing & BD Lead",
    image: portraitUrl({
      skin: "s3",
      hair: "undercut",
      glasses: "square",
      clothes: "tee",
      clothesColor: "blue",
      mood: "smile",
      bg: "sky",
    }),
    style: "simple",
    emoji: "",
    status: "Marketing, partnerships, and vendor updates",
  },
  {
    id: "user_zen_harry",
    name: "Harry Phan",
    email: "harry.phan@commandoss.com",
    handle: "harry",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "quiff",
      glasses: "square",
      clothes: "hoodie",
      clothesColor: "black",
      mood: "smile",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Product engineering and approvals",
  },
  {
    id: "user_zen_nikola",
    name: "Nikola Le",
    email: "nikola.le@commandoss.com",
    handle: "nikola",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "short",
      glasses: "shades",
      extra: "beanie",
      neck: "necklace",
      clothes: "jacket",
      clothesColor: "black",
      mood: "calm",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Security vault & connected app logins",
  },
  {
    id: "user_zen_uy",
    name: "Uy Le",
    email: "uy.le@commandoss.com",
    handle: "uy",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "side",
      glasses: "square",
      clothes: "shirt",
      clothesColor: "white",
      mood: "grin",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Background tasks & live room updates",
  },
  {
    id: "user_zen_ben",
    name: "Ben Ha",
    email: "ben.ha@commandoss.com",
    handle: "ben",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "short",
      glasses: "square",
      clothes: "tee",
      clothesColor: "black",
      mood: "smile",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Browser checks & release quality",
  },
  {
    id: "user_zen_hulk",
    name: "Hulk Nguyen",
    email: "hulk.nguyen@commandoss.com",
    handle: "hulk",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "crew",
      glasses: "none",
      clothes: "overall",
      clothesColor: "navy",
      mood: "smile",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Connected Mac runner & build tools",
  },
  {
    id: "user_zen_rowan",
    name: "Rowan Nguyen",
    email: "rowan.nguyen@commandoss.com",
    handle: "rowan",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "wavy",
      glasses: "round",
      clothes: "blazer",
      clothesColor: "black",
      mood: "calm",
      bg: "sky",
    }),
    style: "technical",
    emoji: "",
    status: "Multi-model AI routing",
  },
  {
    id: "user_zen_ikaris",
    name: "Ikaris Dinh",
    email: "ikaris.dinh@commandoss.com",
    handle: "ikaris",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "quiff",
      glasses: "none",
      clothes: "suit",
      clothesColor: "navy",
      mood: "smile",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Workspace export & portable bundles",
  },
  {
    id: "user_zen_toan",
    name: "Toan Nguyen",
    email: "toan.nguyen@commandoss.com",
    handle: "toan",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "short",
      glasses: "none",
      extra: "cap",
      clothes: "tee",
      clothesColor: "gray",
      mood: "grin",
      bg: "sky",
    }),
    style: "technical",
    emoji: "",
    status: "Slack & Telegram room connections",
  },
  {
    id: "user_zen_henry",
    name: "Henry Nguyen",
    email: "henry.nguyen@commandoss.com",
    handle: "henry",
    title: "Software Engineer",
    image: portraitUrl({
      skin: "s2",
      hair: "spiky",
      glasses: "none",
      clothes: "polo",
      clothesColor: "white",
      mood: "smile",
      bg: "indigo",
    }),
    style: "technical",
    emoji: "",
    status: "Tech Lead · Architecture & sign-offs",
  },
  {
    id: "user_zen_guest",
    name: "External Client",
    email: "guest@partner.example",
    handle: "partner-guest",
    title: "External Guest",
    image: portraitUrl({
      skin: "s3",
      hair: "medium",
      hairColor: "brown",
      glasses: "gold",
      clothes: "blazer",
      clothesColor: "green",
      mood: "smile",
      bg: "amber",
    }),
    style: "simple",
    emoji: "",
    status: "Partner guest · shared room only",
  },
];

export const ZEN_DEMO_PERSONAS: DemoPersonaInfo[] = [
  {
    id: "user_zen_harry",
    name: "Harry Phan",
    email: "harry.phan@commandoss.com",
    roleBadge: "Software Engineer · Owner",
    epicFocus: "Full workspace access, Hold-to-Approve releases, Mac runner & #exec-security",
    handle: "harry",
  },
  {
    id: "user_zen_henry",
    name: "Henry Nguyen",
    email: "henry.nguyen@commandoss.com",
    roleBadge: "Software Engineer · Tech Lead",
    epicFocus: "Safety rules sign-off, activity log review & #exec-security",
    handle: "henry",
  },
  {
    id: "user_zen_daniel",
    name: "Daniel Lam",
    email: "daniel.lam@commandoss.com",
    roleBadge: "Head of CommandOSS",
    epicFocus: "Leadership oversight, #exec-security & partner updates",
    handle: "daniel",
  },
  {
    id: "user_zen_tyr",
    name: "Tyr",
    email: "tyr@commandoss.com",
    roleBadge: "Marketing & BD Lead",
    epicFocus: "Vendor renewals (#ops-triage) & client room; excluded from #exec-security",
    handle: "tyr",
  },
  {
    id: "user_zen_guest",
    name: "External Client",
    email: "guest@partner.example",
    roleBadge: "External Guest",
    epicFocus: "Partner room (#client-shared) only; internal and private rooms stay hidden",
    handle: "partner-guest",
  },
];

export const ALL_SEEDED_EMAILS: string[] = COMMANDOSS_TEAM_ROSTER.map((m) => m.email.toLowerCase());

export const ZEN_ORG_NAME = "Dopa Markets";

export async function seedZenWorkspace(
  db: Database,
  keyWrapper: KeyWrapper,
  platformBlobs?: BlobStore,
): Promise<{ orgId: string; seeded: boolean }> {
  await ensureZenTables(db);
  await ensureMessagePartitions(db, 2);

  const existing = await db
    .select({ id: schema.organizations.id })
    .from(schema.organizations)
    .where(eq(schema.organizations.name, ZEN_ORG_NAME))
    .limit(1);

  if (existing[0]) {
    await db.execute(sql`
      DELETE FROM channel_members
      WHERE org_id = ${existing[0].id}
        AND user_id = 'user_zen_guest'
        AND channel_id NOT IN (
          SELECT id FROM channels WHERE org_id = ${existing[0].id} AND name IN ('client-shared', 'demo-showcase')
        )
    `);
    const demoTokenHash = sha256Hex("agm_ergo_zen_byoc_demo_token");
    await db
      .update(schema.machines)
      .set({ online: false })
      .where(and(eq(schema.machines.orgId, existing[0].id), eq(schema.machines.tokenHash, demoTokenHash)));
    await ensureEthGlobalDiscordChannels(db, existing[0].id);
    await ensureZenDecisionsSeeded(db, existing[0].id);
    await ensureZenShowcaseSeeded(db, existing[0].id, { keyWrapper, platformBlobs });
    return { orgId: existing[0].id, seeded: false };
  }

  // 1. Create the 11 CommandOSS team members + 1 External Guest with pixel portraits (E1 + E2)
  for (const person of COMMANDOSS_TEAM_ROSTER) {
    await db
      .insert(schema.users)
      .values({
        id: person.id,
        name: person.name,
        email: person.email,
        image: person.image,
        emailVerified: true,
        locale: "en",
      })
      .onConflictDoNothing();
  }

  const harryId = "user_zen_harry";
  const henryId = "user_zen_henry";
  const danielId = "user_zen_daniel";
  const tyrId = "user_zen_tyr";
  const benId = "user_zen_ben";
  const guestId = "user_zen_guest";

  // 2. Create workspace & default roles
  const { organization: org, general } = await createOrganization(db, harryId, {
    name: ZEN_ORG_NAME,
    context: ETHGLOBAL_ORG_CONTEXT,
  });

  await createDefaultRoles(db, org.id).catch(() => {});

  // Set workspace timezone to Asia/Ho_Chi_Minh (F2.11) & team mode
  await db
    .insert(schema.organizationSettings)
    .values({
      orgId: org.id,
      timezone: "Asia/Ho_Chi_Minh",
      teamSize: "medium",
      defaultAgentBudgetNanoUsd: 50_000_000_000,
      mode: "team",
      routerModel: "claude-haiku-5-5",
      summaryModel: "claude-haiku-5-5",
    })
    .onConflictDoUpdate({
      target: schema.organizationSettings.orgId,
      set: {
        timezone: "Asia/Ho_Chi_Minh",
        teamSize: "medium",
        defaultAgentBudgetNanoUsd: 50_000_000_000,
        mode: "team",
        routerModel: "claude-haiku-5-5",
        summaryModel: "claude-haiku-5-5",
      },
    });

  // Seed CommandOSS title roles matching https://commandoss.com/ + External Guest (F2.8)
  const [headRole] = await db
    .insert(schema.orgRoles)
    .values({
      orgId: org.id,
      kind: "custom",
      name: "Head of CommandOSS",
      icon: "shield",
      color: "indigo",
      position: 1,
      permissions: ["administrator"],
      mentionable: true,
      hoist: true,
    })
    .returning();

  const [marketingRole] = await db
    .insert(schema.orgRoles)
    .values({
      orgId: org.id,
      kind: "custom",
      name: "Marketing & BD Lead",
      icon: "globe",
      color: "teal",
      position: 2,
      permissions: [
        "post",
        "create_channels",
        "talk_to_agents",
        "assign_work",
        "edit_wiki",
        "upload_files",
        "invite_people",
        "view_usage",
      ],
      mentionable: true,
      hoist: true,
    })
    .returning();

  const [softwareEngineerRole] = await db
    .insert(schema.orgRoles)
    .values({
      orgId: org.id,
      kind: "custom",
      name: "Software Engineer",
      icon: "code",
      color: "violet",
      position: 3,
      permissions: [
        "post",
        "create_channels",
        "talk_to_agents",
        "assign_work",
        "manage_routines",
        "approve_actions",
        "create_agents",
        "manage_agents",
        "control_computers",
        "edit_wiki",
        "upload_files",
        "view_usage",
        "view_audit",
      ],
      mentionable: true,
      hoist: true,
    })
    .returning();

  const [guestRole] = await db
    .insert(schema.orgRoles)
    .values({
      orgId: org.id,
      kind: "custom",
      name: "External Guest",
      icon: "eye",
      color: "amber",
      position: 5,
      permissions: ["post", "talk_to_agents"],
      mentionable: true,
      hoist: true,
    })
    .returning();

  // Configure Harry Phan (owner) + insert remaining 11 workspace members with showActivity = true
  const harrySpec = COMMANDOSS_TEAM_ROSTER.find((m) => m.id === harryId)!;
  await db
    .update(schema.organizationMembers)
    .set({
      handle: harrySpec.handle,
      timezone: "Asia/Ho_Chi_Minh",
      showActivity: true,
      agentStyle: harrySpec.style,
      statusEmoji: harrySpec.emoji,
      statusText: harrySpec.status,
    })
    .where(and(eq(schema.organizationMembers.orgId, org.id), eq(schema.organizationMembers.userId, harryId)));

  for (const m of COMMANDOSS_TEAM_ROSTER) {
    if (m.id === harryId) continue;
    await db
      .insert(schema.organizationMembers)
      .values({
        orgId: org.id,
        userId: m.id,
        role: "member",
        handle: m.handle,
        timezone: "Asia/Ho_Chi_Minh",
        showActivity: true,
        agentStyle: m.style,
        statusEmoji: m.emoji,
        statusText: m.status,
      })
      .onConflictDoNothing();
  }

  const roleIdByTitle: Record<CommandOssTitle, string | undefined> = {
    "Head of CommandOSS": headRole?.id,
    "Marketing & BD Lead": marketingRole?.id,
    "Software Engineer": softwareEngineerRole?.id,
    "External Guest": guestRole?.id,
  };

  for (const m of COMMANDOSS_TEAM_ROSTER) {
    const rid = roleIdByTitle[m.title];
    if (rid) {
      await db
        .insert(schema.organizationMemberRoles)
        .values({ orgId: org.id, userId: m.id, roleId: rid })
        .onConflictDoNothing();
    }
  }

  // 3. Provider credentials (E4: Anthropic, OpenAI, Gemini + custom zroute.ai gateway F4.4)
  const anthropicCred = await createCredential(db, keyWrapper, harryId, org.id, {
    provider: "anthropic",
    label: "zroute.ai · Anthropic Route (Demo)",
    apiKey: `${ZEN_DEMO_KEY_PREFIX}ant-commandoss-0001`,
    makeDefault: true,
  });
  const openaiCred = await createCredential(db, keyWrapper, harryId, org.id, {
    provider: "openai",
    label: "zroute.ai · OpenAI Route (Demo)",
    apiKey: `${ZEN_DEMO_KEY_PREFIX}oai-commandoss-0002`,
  });
  const geminiCred = await createCredential(db, keyWrapper, harryId, org.id, {
    provider: "gemini",
    label: "zroute.ai · Gemini Route (Demo)",
    apiKey: `${ZEN_DEMO_KEY_PREFIX}gem-commandoss-0003`,
  });
  await createCredential(
    db,
    keyWrapper,
    harryId,
    org.id,
    {
      provider: "custom",
      label: "zroute.ai Unified Gateway (F4.4)",
      apiKey: `${ZEN_DEMO_KEY_PREFIX}zroute-gateway-0004`,
      endpoint: {
        style: "openai",
        baseURL: "https://api.zroute.ai/openai",
        models: [
          { id: "zroute-claude-sonnet-5-5", label: "zroute · Claude Sonnet 5.5", check: "ok" },
          { id: "zroute-gemini-4-argon", label: "zroute · Gemini 4 Argon", check: "ok" },
          { id: "byoc-qwen3-coder-32b", label: "BYOC · Qwen3 Coder 32B (Local)", check: "ok" },
        ],
      },
    },
    { net: { allowPrivate: true } },
  );

  // 4. Connected BYOC Machine (outbound-only PQ tunnel, 0 inbound ports)
  const now = new Date();
  const [byocMachine] = await db
    .insert(schema.machines)
    .values({
      orgId: org.id,
      name: "ergo-byoc-mac-studio-01",
      kind: "connected",
      pairedByUserId: harryId,
      tokenHash: sha256Hex("agm_ergo_zen_byoc_demo_token"),
      hostname: "mac-studio-hcmc-01.commandoss.internal",
      os: "darwin",
      arch: "arm64",
      runnerVersion: "0.9.4-pq-mtls",
      protocol: 50,
      workspace: "/Volumes/Dev/ergo-byoc-runner",
      execAllowed: true,
      belongsToWorkspace: true,
      audienceMode: "everyone",
      online: false,
      lastSeenAt: now,
      size: { cpus: 24, memoryGb: 192, diskGb: 2048 },
      load: {
        loadAvg: 1.35,
        loadPeak: 4.1,
        memoryAvg: 0.32,
        memoryPeak: 0.56,
        diskFreeGb: 1480,
        diskUse: 0.28,
        hours: 24,
        at: now.toISOString(),
      },
      access: {
        folders: [{ path: "/Volumes/Dev/ergo-byoc-runner", agents: ["ada", "theo"] }],
        tools: {
          claude: true,
          codex: true,
          antigravity: true,
          commands: true,
          browser: true,
          terminal: true,
        },
      },
      executors: {
        claude: { version: "2.1.4", loggedIn: true, plan: "max" },
        codex: { version: "0.49.0" },
        antigravity: { version: "1.9.2" },
        browser: { available: true, chrome: "136.0" },
        terminal: { available: true },
        detectedAt: now.toISOString(),
      },
    })
    .returning();

  // 5. Agent Groups (Departments) & 4 Autonomous Agent Staff (E6 + M3)
  const [engGroup] = await db
    .insert(schema.agentGroups)
    .values({
      orgId: org.id,
      name: "Engineering & QA",
      position: 0,
      color: "violet",
      icon: "code",
      leadUserId: henryId,
      backupUserId: harryId,
    })
    .returning();

  const [opsGroup] = await db
    .insert(schema.agentGroups)
    .values({
      orgId: org.id,
      name: "Release & Operations",
      position: 1,
      color: "green",
      icon: "rocket",
      leadUserId: danielId,
      backupUserId: tyrId,
    })
    .returning();

  const ada = await createAgent(
    db,
    harryId,
    org.id,
    {
      name: "Ada",
      handle: "ada",
      role: "Staff Engineer",
      instructions:
        "You are @ada, Staff Engineer. Fix bugs, test custom-domain sign-in updates, run tasks on the paired Mac Studio, and export team bundles.",
      credentialId: anthropicCred.id,
      ownerUserId: henryId,
      monthlyBudgetNanoUsd: 40_000_000_000,
    },
    { model: "claude-sonnet-5-5" },
  );
  await setAgentAppearance(db, harryId, org.id, ada.id, {
    color: "violet",
    eyes: "happy",
    accessory: "headphones",
  });

  const theo = await createAgent(
    db,
    harryId,
    org.id,
    {
      name: "Theo",
      handle: "theo",
      role: "QA & Browser Verifier",
      instructions: "You are @theo, QA Engineer. Test live pages on desktop and phone sizes and log clear bug tasks.",
      credentialId: openaiCred.id,
      ownerUserId: benId,
      monthlyBudgetNanoUsd: 25_000_000_000,
    },
    { model: "gpt-6.1-sol" },
  );
  await setAgentAppearance(db, harryId, org.id, theo.id, {
    color: "amber",
    eyes: "wide",
    accessory: "cap",
  });

  const lia = await createAgent(
    db,
    harryId,
    org.id,
    {
      name: "Lia",
      handle: "lia",
      role: "Release Manager",
      instructions:
        "You are @lia, Release Manager. Share daily release summaries and wait for human approval before publishing live.",
      credentialId: anthropicCred.id,
      ownerUserId: harryId,
      monthlyBudgetNanoUsd: 30_000_000_000,
    },
    { model: "claude-sonnet-5-5" },
  );
  await setAgentAppearance(db, harryId, org.id, lia.id, {
    color: "rose",
    eyes: "round",
    accessory: "crown",
  });

  const astra = await createAgent(
    db,
    harryId,
    org.id,
    {
      name: "Astra",
      handle: "astra",
      role: "Business Operations",
      instructions:
        "You are @astra, Operations Teammate. Check vendor renewals and partner updates while keeping private room notes strictly separate.",
      credentialId: geminiCred.id,
      ownerUserId: tyrId,
      monthlyBudgetNanoUsd: 30_000_000_000,
    },
    { model: "gemini-4-argon" },
  );
  await setAgentAppearance(db, harryId, org.id, astra.id, {
    color: "green",
    eyes: "dots",
    accessory: "antenna",
  });

  // Assign groups & connected computer
  await db
    .update(schema.agents)
    .set({
      groupId: engGroup?.id ?? null,
      machineId: byocMachine?.id ?? null,
      statusEmoji: "",
      statusText: "PR #421 merged · Mac Studio ready",
      statusSource: "self",
    })
    .where(eq(schema.agents.id, ada.id));
  await db
    .update(schema.agents)
    .set({
      groupId: engGroup?.id ?? null,
      machineId: byocMachine?.id ?? null,
      statusEmoji: "",
      statusText: "Sign-in tests 200 OK",
      statusSource: "self",
    })
    .where(eq(schema.agents.id, theo.id));
  await db
    .update(schema.agents)
    .set({
      groupId: opsGroup?.id ?? null,
      statusEmoji: "",
      statusText: "Awaiting v2.4.0 deploy sign-off",
      statusSource: "self",
    })
    .where(eq(schema.agents.id, lia.id));
  await db
    .update(schema.agents)
    .set({
      groupId: opsGroup?.id ?? null,
      statusEmoji: "",
      statusText: "Reviewing Q4 renewal contracts",
      statusSource: "self",
    })
    .where(eq(schema.agents.id, astra.id));

  // 6. Seed Agent Skills (F6.3 SKILL.md format)
  const seededSkills = [
    {
      slug: "action-history-check",
      name: "Action History Check",
      description: "Check that every change matches what was approved and writes an activity record.",
      body: "# Action History Check\n\n1. Compare proposed tool changes with the approved card.\n2. Write a signed record to the workspace activity log.",
    },
    {
      slug: "signin-screen-check",
      name: "Sign-In Screen Check",
      description: "Test custom-domain Google sign-in and mobile layouts before going live.",
      body: "# Sign-In Screen Check\n\n1. Open staging sign-in page.\n2. Test custom-domain company invite links on desktop and iPhone.\n3. File a clear task if a screen check fails.",
    },
    {
      slug: "vendor-renewal-check",
      name: "Vendor Renewal Check",
      description: "Check software renewals, invoice changes, and partner updates against team budgets.",
      body: "# Vendor Renewal Check\n\n1. Compare renewal pricing against the approved budget.\n2. Keep private executive notes inside `#exec-security` only.",
    },
  ];
  for (const sk of seededSkills) {
    await db
      .insert(schema.skills)
      .values({
        orgId: org.id,
        slug: sk.slug,
        name: sk.name,
        description: sk.description,
        body: sk.body,
        source: "manual",
        defaultForNewAgents: true,
        createdByUserId: harryId,
      })
      .onConflictDoNothing();
  }

  // 7. Create Channels (team rooms, private rooms, and shared client rooms)
  const [releaseChan] = await db
    .insert(schema.channels)
    .values({
      orgId: org.id,
      name: "release-2-4",
      topic: "Custom-domain Google sign-in fix, browser checks, and v2.4.0 team approval",
      visibility: "public",
      kind: "channel",
      createdByUserId: harryId,
      position: 0,
    })
    .returning();

  const [opsChan] = await db
    .insert(schema.channels)
    .values({
      orgId: org.id,
      name: "ops-triage",
      topic: "Vendor contract checks, operations tasks, and Slack or Telegram updates",
      visibility: "public",
      kind: "channel",
      createdByUserId: tyrId,
      position: 2,
    })
    .returning();

  const [archChan] = await db
    .insert(schema.channels)
    .values({
      orgId: org.id,
      name: "zen-architecture",
      topic: "Team safety rules, approvals setup, and product guides",
      visibility: "public",
      kind: "channel",
      createdByUserId: henryId,
      position: 3,
    })
    .returning();

  const [execSecChan] = await db
    .insert(schema.channels)
    .values({
      orgId: org.id,
      name: "exec-security",
      topic: "Private leadership room: pricing floor and security schedule. Hidden from guests and non-members.",
      visibility: "private",
      kind: "channel",
      createdByUserId: harryId,
      position: 4,
    })
    .returning();

  const [clientSharedChan] = await db
    .insert(schema.channels)
    .values({
      orgId: org.id,
      name: "client-shared",
      topic: "Shared client room: approved updates shared with External Client and @astra",
      visibility: "private",
      kind: "channel",
      createdByUserId: tyrId,
      position: 5,
    })
    .returning();

  // Private DM between Harry Phan and @astra (E9 private session memory isolation)
  const dmKey = `a:${astra.id}|u:${harryId}`;
  const [harryAstraDm] = await db
    .insert(schema.channels)
    .values({
      orgId: org.id,
      name: `dm-${harryId.slice(-6)}-${astra.id.slice(0, 6)}`,
      topic: "",
      visibility: "private",
      kind: "dm",
      dmKey,
      createdByUserId: harryId,
    })
    .returning();

  if (!releaseChan || !opsChan || !archChan || !execSecChan || !clientSharedChan || !harryAstraDm) {
    throw new Error("Failed to seed workspace channels");
  }

  // Channel memberships: all 11 CommandOSS staff join public channels
  const commandOssUsers = COMMANDOSS_TEAM_ROSTER.filter((m) => m.id !== guestId).map((m) => m.id);
  for (const uid of commandOssUsers) {
    for (const ch of [general, releaseChan, opsChan, archChan]) {
      await db
        .insert(schema.channelMembers)
        .values({ orgId: org.id, channelId: ch.id, userId: uid })
        .onConflictDoNothing();
    }
  }
  // #exec-security: ONLY Harry Phan + Henry Nguyen + Daniel Lam + @astra + @ada
  for (const uid of [harryId, henryId, danielId]) {
    await db
      .insert(schema.channelMembers)
      .values({ orgId: org.id, channelId: execSecChan.id, userId: uid })
      .onConflictDoNothing();
  }
  // #client-shared: Harry Phan + Daniel Lam + Tyr + External Guest + @astra
  for (const uid of [harryId, danielId, tyrId, guestId]) {
    await db
      .insert(schema.channelMembers)
      .values({ orgId: org.id, channelId: clientSharedChan.id, userId: uid })
      .onConflictDoNothing();
  }

  // Add agents to channels
  await addChannelMember(db, harryId, org.id, general.id, { agentId: ada.id });
  await addChannelMember(db, harryId, org.id, general.id, { agentId: astra.id });

  for (const ag of [ada, theo, lia]) {
    await addChannelMember(db, harryId, org.id, releaseChan.id, { agentId: ag.id });
  }
  await addChannelMember(db, harryId, org.id, opsChan.id, { agentId: astra.id });
  await addChannelMember(db, harryId, org.id, opsChan.id, { agentId: lia.id });
  for (const ag of [ada, theo, lia, astra]) {
    await addChannelMember(db, harryId, org.id, archChan.id, { agentId: ag.id });
  }
  await addChannelMember(db, harryId, org.id, execSecChan.id, { agentId: astra.id });
  await addChannelMember(db, harryId, org.id, execSecChan.id, { agentId: ada.id });
  await addChannelMember(db, harryId, org.id, clientSharedChan.id, { agentId: astra.id });

  await db
    .insert(schema.channelMembers)
    .values([
      { orgId: org.id, channelId: harryAstraDm.id, userId: harryId },
      { orgId: org.id, channelId: harryAstraDm.id, agentId: astra.id },
    ])
    .onConflictDoNothing();

  // Point startChannelId so signing in lands straight on the flagship channel
  for (const uid of commandOssUsers) {
    await db
      .update(schema.organizationMembers)
      .set({ startPage: "channel", startChannelId: releaseChan.id })
      .where(and(eq(schema.organizationMembers.orgId, org.id), eq(schema.organizationMembers.userId, uid)));
  }
  await db
    .update(schema.organizationMembers)
    .set({ startPage: "channel", startChannelId: clientSharedChan.id })
    .where(and(eq(schema.organizationMembers.orgId, org.id), eq(schema.organizationMembers.userId, guestId)));

  // 8. Kanban Tasks (#14..#17) & Routines (E10)
  await db
    .insert(schema.issueCounters)
    .values({ orgId: org.id, last: 17 })
    .onConflictDoUpdate({ target: schema.issueCounters.orgId, set: { last: 17 } });

  const [task14] = await db
    .insert(schema.issues)
    .values({
      orgId: org.id,
      number: 14,
      title: "Fix Google sign-in invite links on custom company domains",
      description:
        "Staging tests hit an error on `/api/auth/google-invite` when a company invited teammates using a verified custom email domain.",
      status: "in_review",
      priority: "high",
      assigneeType: "agent",
      assigneeId: ada.id,
      labels: ["release-2.4", "sign-in", "regression"],
      channelId: releaseChan.id,
      pullRequests: [{ number: 421, url: "https://github.com/ErgoAILabs/ergo-zen/pull/421", openedBy: "ada" }],
      criteria: [
        {
          id: "c1",
          text: "Confirm the custom-domain sign-in error on staging",
          done: true,
          doneBy: { type: "agent", id: theo.id },
        },
        {
          id: "c2",
          text: "Accept verified custom domains during Google invite checks",
          done: true,
          doneBy: { type: "agent", id: ada.id },
        },
        {
          id: "c3",
          text: "Pass desktop and iPhone sign-in checks",
          done: true,
          doneBy: { type: "agent", id: theo.id },
        },
      ],
      source: { type: "agent", agentId: theo.id },
      createdByType: "agent",
      createdById: theo.id,
    })
    .returning();

  const extraTasks = [
    {
      number: 15,
      title: "Review the 9 workspace safety rules",
      description: "Review and approve the 9 team safety and privacy rules in Safety & Export.",
      status: "in_progress" as const,
      priority: "high" as const,
      assigneeType: "person",
      assigneeId: henryId,
      labels: ["safety", "rules"],
      channelId: archChan.id,
    },
    {
      number: 16,
      title: "Check November vendor invoices and renewal dates",
      description:
        "Astra compares October and November vendor invoices against budget caps and saves renewal drafts for Tyr.",
      status: "in_progress" as const,
      priority: "normal" as const,
      assigneeType: "agent",
      assigneeId: astra.id,
      labels: ["operations"],
      channelId: opsChan.id,
    },
    {
      number: 17,
      title: "Confirm fast Mac setup over an encrypted connection",
      description: "Confirm `ergo-byoc-mac-studio-01` connects in under 5 minutes with zero open firewall ports.",
      status: "done" as const,
      priority: "normal" as const,
      assigneeType: "agent",
      assigneeId: ada.id,
      labels: ["computers", "security"],
      channelId: archChan.id,
    },
  ];
  for (const t of extraTasks) {
    await db.insert(schema.issues).values({
      orgId: org.id,
      ...t,
      createdByType: "person",
      createdById: harryId,
    });
  }

  // Routines (Asia/Ho_Chi_Minh)
  const [digestRoutine] = await db
    .insert(schema.routines)
    .values({
      orgId: org.id,
      agentId: lia.id,
      name: "Morning release update",
      prompt: "Summarize overnight code changes, open blockers, and whether today's release is ready.",
      target: { type: "channel", channelId: releaseChan.id },
      triggerType: "schedule",
      phrase: "every weekday at 08:30",
      cron: "30 8 * * 1-5",
      timezone: "Asia/Ho_Chi_Minh",
      rule: { freq: "weekly", byWeekday: ["MO", "TU", "WE", "TH", "FR"], times: ["08:30"] },
      active: true,
      access: "read",
      report: "always",
      lastRunAt: new Date(now.getTime() - 45 * 60_000),
      nextRunAt: new Date(now.getTime() + 20 * 3600_000),
      createdByUserId: harryId,
    })
    .returning();

  if (!task14 || !digestRoutine) {
    throw new Error("Failed to seed task14 or digestRoutine");
  }

  await db.insert(schema.routines).values([
    {
      orgId: org.id,
      agentId: theo.id,
      name: "Sign-in screen check",
      prompt:
        "Test Google sign-in and pricing pages across desktop and phone views before a release and flag any error.",
      target: { type: "channel", channelId: releaseChan.id },
      triggerType: "schedule",
      phrase: "every 4 hours",
      cron: "0 */4 * * *",
      timezone: "Asia/Ho_Chi_Minh",
      rule: { freq: "hourly", interval: 4, times: ["00:00"] },
      active: true,
      access: "act",
      report: "when_new",
      lastRunAt: new Date(now.getTime() - 40 * 60_000),
      nextRunAt: new Date(now.getTime() + 3 * 3600_000),
      createdByUserId: benId,
    },
    {
      orgId: org.id,
      agentId: astra.id,
      name: "Weekly vendor renewal check",
      prompt: "Scan incoming vendor invoices and upcoming renewals, then post a plain summary in #ops-triage.",
      target: { type: "channel", channelId: opsChan.id },
      triggerType: "schedule",
      phrase: "every Monday at 09:00",
      cron: "0 9 * * 1",
      timezone: "Asia/Ho_Chi_Minh",
      rule: { freq: "weekly", byWeekday: ["MO"], times: ["09:00"] },
      active: true,
      access: "read",
      report: "always",
      lastRunAt: new Date(now.getTime() - 120 * 60_000),
      nextRunAt: new Date(now.getTime() + 72 * 3600_000),
      createdByUserId: tyrId,
    },
  ]);

  // 9. Seed Hero Timeline in #release-2-4 (Routine pill + Browser pixel strip + Created task #14 + Used 4 tools + Hold to approve)
  const tMinus = (mins: number) => new Date(now.getTime() - mins * 60_000);

  // Message 1: Lia Routine Digest
  const msg1Id = Bun.randomUUIDv7();
  await db.insert(schema.messages).values({
    id: msg1Id,
    createdAt: tMinus(38),
    orgId: org.id,
    channelId: releaseChan.id,
    authorType: "agent",
    authorAgentId: lia.id,
    body: "3 PRs merged overnight, 0 open blockers. Staging is on `2.4.0-rc.3` (14 commits). Ready for smoke check, @theo.",
    mentionedAgentIds: [theo.id],
    meta: {
      routine: {
        id: digestRoutine.id,
        name: "Release digest",
        runId: Bun.randomUUIDv7(),
      },
    },
  });

  // Message 2: Theo Browser Smoke Check + Created task #14
  const theoRunId = Bun.randomUUIDv7();
  const msg2Id = Bun.randomUUIDv7();
  await db.insert(schema.agentRuns).values({
    id: theoRunId,
    orgId: org.id,
    agentId: theo.id,
    channelId: releaseChan.id,
    threadRootId: msg1Id,
    triggerMessageId: msg1Id,
    trigger: "mention",
    hop: 1,
    status: "done",
    replyMessageId: msg2Id,
    issueId: task14.id,
    turns: 2,
    brain: "model",
    createdAt: tMinus(35),
    startedAt: tMinus(35),
    finishedAt: tMinus(34),
  });

  await db.insert(schema.messages).values({
    id: msg2Id,
    createdAt: tMinus(34),
    orgId: org.id,
    channelId: releaseChan.id,
    threadId: msg1Id,
    authorType: "agent",
    authorAgentId: theo.id,
    agentRunId: theoRunId,
    hop: 1,
    body: "Tested Google sign-in on `2.4.0-rc.3`. Gmail logins pass, but company invites on custom domains return `HTTP 422` (`domain_mismatch`). Opened task **#14** so we hold the `2.4.0` release until fixed.",
    meta: {
      browser: {
        steps: [
          {
            tool: "browser_open",
            detail: "staging.commandoss.dev/invite",
            at: tMinus(35).toISOString(),
            failed: false,
          },
          {
            tool: "browser_click",
            detail: "Sign in with custom company domain",
            at: tMinus(35).toISOString(),
            failed: false,
          },
          {
            tool: "browser_read",
            detail: "POST /auth/google-invite -> 422",
            at: tMinus(34).toISOString(),
            failed: true,
          },
          {
            tool: "browser_screenshot",
            detail: "signin-custom-domain-422.png",
            at: tMinus(34).toISOString(),
            failed: false,
          },
        ],
      },
    },
  });

  await db.insert(schema.agentActions).values({
    orgId: org.id,
    runId: theoRunId,
    agentId: theo.id,
    channelId: releaseChan.id,
    messageId: msg2Id,
    kind: "issue.created",
    targetType: "issue",
    targetId: task14.id,
    target: {
      type: "issue",
      id: task14.id,
      number: 14,
      title: "Google invite sign-in fails on verified custom domains",
    },
    params: {},
    undoableUntil: new Date(now.getTime() + 24 * 3600_000),
    createdAt: tMinus(34),
  });

  // Message 3: Harry Phan steers @ada
  const msg3Id = Bun.randomUUIDv7();
  await db.insert(schema.messages).values({
    id: msg3Id,
    createdAt: tMinus(28),
    orgId: org.id,
    channelId: releaseChan.id,
    authorType: "person",
    authorUserId: harryId,
    body: "@ada fix custom-domain Google invite matching for #14 on the Mac Studio runner and verify desktop + phone login with @theo before we cut `2.4.0`.",
    mentionedAgentIds: [ada.id, theo.id],
  });

  // Message 4: Ada fixes #14 with "Used 4 tools · 12 s" expandable run steps
  const adaRunId = Bun.randomUUIDv7();
  const msg4Id = Bun.randomUUIDv7();
  await db.insert(schema.agentRuns).values({
    id: adaRunId,
    orgId: org.id,
    agentId: ada.id,
    channelId: releaseChan.id,
    threadRootId: msg3Id,
    triggerMessageId: msg3Id,
    trigger: "mention",
    hop: 1,
    status: "done",
    replyMessageId: msg4Id,
    issueId: task14.id,
    turns: 3,
    brain: "model",
    createdAt: tMinus(26),
    startedAt: tMinus(26),
    finishedAt: tMinus(25),
  });

  const adaSteps = [
    {
      seq: 1,
      kind: "tool_call" as const,
      data: { id: "tc_1", name: "read_issue", input: { number: 14 } },
    },
    {
      seq: 2,
      kind: "tool_result" as const,
      data: {
        toolUseId: "tc_1",
        name: "read_issue",
        content: "Task #14: Custom-domain Google sign-in check",
        isError: false,
      },
    },
    {
      seq: 3,
      kind: "tool_call" as const,
      data: { id: "tc_2", name: "run_command", input: { command: "bun test packages/auth/google-invite.test.ts" } },
    },
    {
      seq: 4,
      kind: "tool_result" as const,
      data: {
        toolUseId: "tc_2",
        name: "run_command",
        content: "14 pass, 0 fail (custom domain invites verified)",
        isError: false,
      },
    },
    {
      seq: 5,
      kind: "tool_call" as const,
      data: {
        id: "tc_3",
        name: "github_create_pull_request",
        input: {
          repo: "ErgoAILabs/ergo-zen",
          title: "fix(auth): accept verified custom domains in Google invites (#421)",
        },
      },
    },
    {
      seq: 6,
      kind: "tool_result" as const,
      data: {
        toolUseId: "tc_3",
        name: "github_create_pull_request",
        content: "Opened PR #421 and deployed to staging 2.4.0-rc.4",
        isError: false,
      },
    },
  ];
  for (const s of adaSteps) {
    await db.insert(schema.agentRunSteps).values({
      orgId: org.id,
      runId: adaRunId,
      seq: s.seq,
      kind: s.kind,
      data: s.data,
      createdAt: tMinus(25),
    });
  }

  await db.insert(schema.messages).values({
    id: msg4Id,
    createdAt: tMinus(25),
    orgId: org.id,
    channelId: releaseChan.id,
    threadId: msg3Id,
    authorType: "agent",
    authorAgentId: ada.id,
    agentRunId: adaRunId,
    hop: 1,
    body: "Updated custom-domain Google sign-in matching in `packages/auth/google-invite.ts` on `ergo-byoc-mac-studio-01`, passed all 14 domain tests, and opened **PR #421** (`2.4.0-rc.4`). @theo re-checked desktop and iPhone login: `200 OK`. Ready for @lia to stage release approval.",
    meta: {
      work: {
        steps: 4,
        durationMs: 11_800,
        calls: [
          { name: "read_issue", n: 1 },
          { name: "run_command", n: 2 },
          { name: "github_create_pull_request", connector: "github", service: "github", n: 1 },
        ],
      },
    },
  });

  // Message 5: Lia posts live pending "Hold to approve" card (payload-hash-bound approval)
  const liaApprovalRunId = Bun.randomUUIDv7();
  const approvalMsgId = Bun.randomUUIDv7();
  const approvalId = Bun.randomUUIDv7();
  const deployParams = {
    repository: "ErgoAILabs/ergo-zen",
    environment: "production",
    tag: "v2.4.0",
    commitSha: "9f42c18e7b204d11a83c",
    smokeVerifiedBy: "@theo",
  };
  const deployActionHash = hashCanonical({
    tool: "github_create_deployment",
    scope: "github:deployments:write",
    connectionId: null,
    params: deployParams,
  });

  await db.insert(schema.agentRuns).values({
    id: liaApprovalRunId,
    orgId: org.id,
    agentId: lia.id,
    channelId: releaseChan.id,
    threadRootId: msg3Id,
    triggerMessageId: msg4Id,
    trigger: "mention",
    hop: 2,
    status: "waiting_approval",
    turns: 1,
    brain: "model",
    createdAt: tMinus(20),
    startedAt: tMinus(20),
  });

  await db.insert(schema.messages).values({
    id: approvalMsgId,
    createdAt: tMinus(20),
    orgId: org.id,
    channelId: releaseChan.id,
    authorType: "agent",
    authorAgentId: lia.id,
    agentRunId: liaApprovalRunId,
    hop: 2,
    body: "",
    meta: { approvalId },
  });

  await db.insert(schema.approvals).values({
    id: approvalId,
    orgId: org.id,
    runId: liaApprovalRunId,
    agentId: lia.id,
    channelId: releaseChan.id,
    threadRootId: msg3Id,
    messageId: approvalMsgId,
    toolUseId: "toolu_zen_deploy_240",
    tool: "github_create_deployment",
    scope: "github:deployments:write",
    params: deployParams,
    actionHash: deployActionHash,
    title: "Approve release v2.4.0",
    detail: "GitHub · ErgoAILabs/ergo-zen (v2.4.0 customer release)",
    why: "Publishes the custom-domain Google sign-in fix in PR #421 and passes @theo's desktop and phone checks. Holds for human approval before publishing.",
    status: "pending",
    ownerUserId: harryId,
    requestedByUserId: harryId,
    highRisk: true,
    expiresAt: new Date(now.getTime() + 48 * 3600_000),
    createdAt: tMinus(20),
  });

  // 10. Seed messages in #ops-triage, #zen-architecture, #exec-security, #client-shared, and Harry<->Astra DM
  await db.insert(schema.messages).values([
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(50),
      orgId: org.id,
      channelId: general.id,
      authorType: "person",
      authorUserId: danielId,
      body: "Welcome to the **Dopa Markets** workspace! Open **Markets** in the left sidebar for Tachi BTC x402, Uniswap v4 DopaRiskGuardHook, ENS ERC-8004 policy limits, and Hedera HTS/HCS receipts, check `#ops-triage` for risk reviews, or inspect **Safety & Export** for ML-DSA-65 signed backups.",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(44),
      orgId: org.id,
      channelId: opsChan.id,
      authorType: "person",
      authorUserId: tyrId,
      body: "@astra Please check Google Drive for November cloud software renewals against our budget cap and confirm the team channel connection.",
      mentionedAgentIds: [astra.id],
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(42),
      orgId: org.id,
      channelId: opsChan.id,
      authorType: "agent",
      authorAgentId: astra.id,
      hop: 1,
      body: "Finished the November contract check:\n1. **Renewal Cost**: Datapipe Analytics matches our $4,200/mo budget with no increase; safe to renew.\n2. **Verified Channel Link**: Connected Tyr's Slack handle `@tyr.bd` cleanly so updates post under his permission scope.",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(40),
      orgId: org.id,
      channelId: archChan.id,
      authorType: "person",
      authorUserId: henryId,
      body: "Team: Checking our core safety promises today: private rooms stay separate, big deploys pause for human approval, everything is logged, and teams can export their workspace anytime.",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(39),
      orgId: org.id,
      channelId: archChan.id,
      authorType: "agent",
      authorAgentId: ada.id,
      hop: 1,
      body: "All safety checks are active in this workspace. Open **Safety & Export** in the top-left sidebar to review approvals, inspect the signed activity log, or switch to **External Client (Guest)** to confirm `#exec-security` stays hidden.",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(30),
      orgId: org.id,
      channelId: execSecChan.id,
      authorType: "person",
      authorUserId: harryId,
      body: "PRIVATE LEADERSHIP NOTE: Enterprise partner pricing floor is `$2,500/mo` and key rotation runs Sunday 02:00 ICT. @astra Keep this strictly inside `#exec-security`.",
      mentionedAgentIds: [astra.id],
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(29),
      orgId: org.id,
      channelId: execSecChan.id,
      authorType: "agent",
      authorAgentId: astra.id,
      hop: 1,
      body: "Locked to `#exec-security` only. Shared team rooms (`#ops-triage`, `#release-2-4`), customer rooms (`#client-shared`), and guest logins cannot view or search these notes.",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(24),
      orgId: org.id,
      channelId: clientSharedChan.id,
      authorType: "person",
      authorUserId: guestId,
      body: "Hi team! Checking in on the `v2.4.0` custom-domain Google sign-in update for our pilot workspace. Can `@astra` share an update here?",
      mentionedAgentIds: [astra.id],
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(23),
      orgId: org.id,
      channelId: clientSharedChan.id,
      authorType: "agent",
      authorAgentId: astra.id,
      hop: 1,
      body: "Welcome! Release `v2.4.0-rc.4` passed all custom-domain Google sign-in checks (`PR #421`) and is waiting for team sign-off before going live. (External guests only see approved updates posted in `#client-shared`.)",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(18),
      orgId: org.id,
      channelId: harryAstraDm.id,
      authorType: "person",
      authorUserId: harryId,
      body: "Private DM note: keep our Series A board deck draft strictly in this direct message.",
    },
    {
      id: Bun.randomUUIDv7(),
      createdAt: tMinus(17),
      orgId: org.id,
      channelId: harryAstraDm.id,
      authorType: "agent",
      authorAgentId: astra.id,
      hop: 1,
      body: "Saved to this private DM only. Shared team channels using `@astra` never have access to your direct message notes.",
    },
  ]);

  // Seed scoped context_items memories proving E9 channelIds isolation
  await db.insert(schema.contextItems).values([
    {
      orgId: org.id,
      kind: "rule",
      scopeType: "agent",
      scopeId: astra.id,
      agentId: astra.id,
      subjectKey: "dm-series-a-deck-confidential",
      title: "Private DM rule: Series A board deck draft",
      content: "Keep Series A board deck notes strictly inside Harry Phan's private DM session.",
      channelIds: [harryAstraDm.id],
      trust: "high",
      verified: true,
      createdByKind: "person",
      createdById: harryId,
    },
    {
      orgId: org.id,
      kind: "fact",
      scopeType: "channel",
      scopeId: execSecChan.id,
      subjectKey: "exec-security-pricing-floor",
      title: "Confidential enterprise design-partner floor",
      content: "Enterprise floor is $2,500/mo; root KMS rotation runs Sunday 02:00 Asia/Ho_Chi_Minh.",
      channelIds: [execSecChan.id],
      trust: "high",
      verified: true,
      createdByKind: "person",
      createdById: harryId,
    },
    {
      orgId: org.id,
      kind: "decision",
      scopeType: "org",
      scopeId: org.id,
      subjectKey: "zen-pq-ml-dsa-65-mandate",
      title: "100% ML-DSA-65 Provenance Guardrail (M5)",
      content: "Every agent action and human approval emits a hash-chained NIST FIPS 204 ML-DSA-65 receipt.",
      channelIds: [],
      trust: "high",
      verified: true,
      createdByKind: "person",
      createdById: henryId,
    },
  ]);

  // 11. Seed Wiki Pages (Plain everyday team guides)
  const wikiDocs = [
    {
      slug: "ergo-zen-prd-overview",
      title: "Welcome to CommandOSS Workspace",
      folder: "Team Guides",
      tags: ["guide", "onboarding", "workspace"],
      pinned: true,
      agentContext: true,
      body: [
        "# Welcome to CommandOSS Workspace",
        "",
        "CommandOSS gives your product, engineering, and operations teams shared chat rooms where AI teammates (`@ada`, `@theo`, `@lia`, and `@astra`) help run tasks, check releases, and wait for your approval before anything goes live.",
        "",
        "## Quick 4-step tour",
        "1. **People & Guests**: 11 CommandOSS team members (`Head of CommandOSS`, `Marketing & BD Lead`, `Software Engineer`) work together alongside 1 scoped `External Guest` in `Asia/Ho_Chi_Minh`.",
        "2. **Models & Export**: Choose Anthropic, OpenAI, Gemini, or `zroute.ai`, and export your workspace bundle cleanly without exposing API keys.",
        "3. **Rooms With Clear Access**: Public channels (`#general`, `#release-2-4`, `#ops-triage`) stay open to the team, `#exec-security` stays private to admins, and `#client-shared` shows guests only approved client updates.",
        "4. **Human Approvals & Shared Computer**: Review plain Before/After changes before a deploy or customer email runs, or run heavy browser checks on your paired Mac Studio (`ergo-byoc-mac-studio-01`).",
      ].join("\n"),
    },
    {
      slug: "ml-dsa-65-provenance-spec",
      title: "Private Rooms & Client Access",
      folder: "Team Guides",
      tags: ["privacy", "rooms", "guests"],
      pinned: true,
      agentContext: false,
      body: [
        "# Private Rooms & Client Access",
        "",
        "Each room keeps its own context so private notes and client chats never mix.",
        "",
        "1. **Private Admin Room**: `#exec-security` is visible only to invited workspace leads and keeps security keys and budget notes separated from public channels.",
        "2. **External Guest Scope**: Guests in `#client-shared` see only messages and deliverables shared directly in that room.",
        "3. **Signed Action History**: Every completed agent task and human approval writes a tamper-checked record so your team can see who requested and approved each step.",
      ].join("\n"),
    },
    {
      slug: "tech-lead-decisions-d1-d9",
      title: "Approvals & Safety Rules",
      folder: "Team Guides",
      tags: ["approvals", "safety", "rules"],
      pinned: false,
      agentContext: false,
      body: [
        "# Approvals & Safety Rules",
        "",
        "Open **Safety & Export** in the left sidebar to review or update the 9 team safety rules (`Agree` or `Adjust`). Whenever an agent prepares a release deploy, customer email, or preview change, hold to approve the exact previewed action before it runs.",
      ].join("\n"),
    },
  ];
  for (const doc of wikiDocs) {
    await db.insert(schema.wikiPages).values({
      orgId: org.id,
      slug: doc.slug,
      title: doc.title,
      folder: doc.folder,
      tags: doc.tags,
      pinned: doc.pinned,
      agentContext: doc.agentContext,
      body: doc.body,
      createdByType: "person",
      createdById: henryId,
      updatedByType: "person",
      updatedById: henryId,
    });
  }

  // Mark channels read up to recent messages so unread badges look crisp (leaving 1 unread in #zen-architecture)
  for (const uid of COMMANDOSS_TEAM_ROSTER.map((p) => p.id)) {
    for (const ch of [general, releaseChan, opsChan, execSecChan, clientSharedChan]) {
      await db
        .insert(schema.channelReads)
        .values({ orgId: org.id, channelId: ch.id, userId: uid, lastReadAt: now })
        .onConflictDoNothing();
    }
  }

  // 12. Audit Log entries + Post-Quantum ML-DSA-65 Ledger Chain + Tech Lead governance decisions
  await recordAudit(db, {
    orgId: org.id,
    actor: { type: "person", id: harryId },
    action: "machine.paired",
    target: { type: "machine", id: byocMachine?.id ?? null },
    details: { name: "ergo-byoc-mac-studio-01", inboundPorts: 0, tunnel: "outbound-pq-mtls" },
  });
  await recordAudit(db, {
    orgId: org.id,
    actor: { type: "agent", id: lia.id },
    action: "approval.requested",
    target: { type: "approval", id: approvalId },
    channelId: releaseChan.id,
    runId: liaApprovalRunId,
    onBehalfOfUserId: harryId,
    details: { tool: "github_create_deployment", tag: "v2.4.0", actionHash: deployActionHash.slice(0, 16) },
  });

  // Register PQ identities & initial hash-chained ML-DSA-65 receipts
  for (const p of COMMANDOSS_TEAM_ROSTER) {
    await upsertPqEntity(db, {
      entityId: p.id,
      orgId: org.id,
      entityKind: "person",
      displayName: p.name,
      roleLabel: p.title,
    });
  }
  for (const ag of [
    { handle: "ada", label: "Staff Engineer" },
    { handle: "theo", label: "QA & Browser Verifier" },
    { handle: "lia", label: "Release Manager" },
    { handle: "astra", label: "Business Operations" },
  ]) {
    await upsertPqEntity(db, {
      entityId: `agent:${ag.handle}`,
      orgId: org.id,
      entityKind: "agent",
      displayName: `@${ag.handle}`,
      roleLabel: ag.label,
    });
  }
  await upsertPqEntity(db, {
    entityId: "machine:ergo-byoc-mac-studio-01",
    orgId: org.id,
    entityKind: "machine",
    displayName: "ergo-byoc-mac-studio-01",
    roleLabel: "BYOC arm64 Runner (0 inbound ports)",
  });

  await appendZenReceipt(db, {
    orgId: org.id,
    actorId: harryId,
    actorKind: "person",
    actionType: "workspace.bootstrapped",
    epicRef: "E1 + E2 + F2.11",
    targetRef: org.id,
    summary: "Initialized CommandOSS · Ergo ZEN workspace (11 CommandOSS staff + Scoped Guest, Asia/Ho_Chi_Minh)",
    payload: { orgName: ZEN_ORG_NAME, timezone: "Asia/Ho_Chi_Minh", commandOssCount: 11 },
    createdAt: tMinus(55),
  });
  await appendZenReceipt(db, {
    orgId: org.id,
    actorId: "machine:ergo-byoc-mac-studio-01",
    actorKind: "machine",
    actionType: "byoc.tunnel_attested",
    epicRef: "E16 + Q1",
    targetRef: byocMachine?.id ?? "byoc-01",
    summary: "Enrolled ergo-byoc-mac-studio-01 via outbound PQ mTLS tunnel (0 inbound firewall ports)",
    payload: { hostname: "mac-studio-hcmc-01.commandoss.internal", inboundPortsOpen: 0, enrollSeconds: 142 },
    createdAt: tMinus(48),
  });
  await appendZenReceipt(db, {
    orgId: org.id,
    actorId: "agent:astra",
    actorKind: "agent",
    actionType: "channel.handle_linked",
    epicRef: "E8 + E9 + D1",
    targetRef: "slack:@tyr.bd",
    summary: "Bound Slack @tyr.bd to E1 identity user_zen_tyr and enforced #exec-security memory ACL",
    payload: { externalHandle: "slack:@tyr.bd", ergoUserId: tyrId, isolatedChannels: ["exec-security"] },
    createdAt: tMinus(42),
  });
  await appendZenReceipt(db, {
    orgId: org.id,
    actorId: "agent:theo",
    actorKind: "agent",
    actionType: "browser.smoke_and_issue",
    epicRef: "E10 + E11",
    targetRef: "task:#14",
    summary: "Caught HTTP 422 on custom-domain Google invite and opened Task #14 with Undo receipt",
    payload: { issueNumber: 14, status: 422, url: "staging.commandoss.dev/invite" },
    createdAt: tMinus(34),
  });
  await appendZenReceipt(db, {
    orgId: org.id,
    actorId: "agent:ada",
    actorKind: "agent",
    actionType: "code.pr_opened",
    epicRef: "E10 + E16",
    targetRef: "PR#421",
    summary: "Shipped PR #421 on BYOC runner fixing custom-domain Google sign-in (14/14 tests green)",
    payload: { pr: 421, machine: "ergo-byoc-mac-studio-01", testsPassed: 14 },
    createdAt: tMinus(25),
  });
  await appendZenReceipt(db, {
    orgId: org.id,
    actorId: "agent:lia",
    actorKind: "agent",
    actionType: "approval.checkpoint_paused",
    epicRef: "E14 + D7",
    targetRef: approvalId,
    summary: `Paused production deploy v2.4.0 on Hold-to-Approve card (action_hash=${deployActionHash.slice(0, 12)}…)`,
    payload: { approvalId, actionHash: deployActionHash, tag: "v2.4.0" },
    createdAt: tMinus(20),
  });

  await ensureEthGlobalDiscordChannels(db, org.id);
  await ensureZenDecisionsSeeded(db, org.id);
  await ensureZenShowcaseSeeded(db, org.id, { keyWrapper, platformBlobs });

  return { orgId: org.id, seeded: true };
}
