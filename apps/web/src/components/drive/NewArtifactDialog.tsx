import type { ArtifactContent } from "@agenteschat/client";
import { keys, useChannels } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { Button, Dialog, DialogBody, DialogFooter, Field, Input, Segmented, Select, Textarea } from "@agenteschat/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/context";
import { useOrg } from "@/components/org-context";
import { useToast } from "@/lib/toast";

type DocFormat = "document" | "table";

interface DocTemplate {
  id: string;
  label: string;
  title: string;
  format: DocFormat;
  channelName?: string;
  body: string;
}

const DOC_TEMPLATES: readonly DocTemplate[] = [
  {
    id: "blank",
    label: "Blank Doc",
    title: "",
    format: "document",
    body: "# Title\n\nWrite markdown notes, specs, or verification steps here.",
  },
  {
    id: "track",
    label: "ETHGlobal Track Spec",
    title: "ETHGlobal Track Architecture Brief",
    format: "document",
    channelName: "ensv2-agents",
    body: [
      "# Track Integration Spec",
      "",
      "1. **Protocol Target**: ENSv2 / Uniswap v4 / Hedera HTS / Tachi BTC x402.",
      "2. **Verification Proof**: Live transaction hashes, RPC blocks, and allow/block test assertions.",
      "3. **Demo Owner**: `@ada` & `@theo`.",
    ].join("\n"),
  },
  {
    id: "policy",
    label: "Agent Risk Policy",
    title: "Agent Execution & Guardrail Policy",
    format: "document",
    channelName: "uniswap-v4-hooks",
    body: [
      "# Agent Risk Guardrail Policy",
      "",
      "1. Auto-approve ceiling: `$500` USD notional.",
      "2. Max slippage cap: `35 bps` with mandatory stop-loss verification.",
      "3. Required ENS EAC bitmask: `ROLE_EXECUTE_SWAP`.",
    ].join("\n"),
  },
  {
    id: "table",
    label: "Bounty Table",
    title: "Sponsor Track Deliverables",
    format: "table",
    channelName: "hedera-treasury",
    body: [
      "Sponsor, Prize, Lead, Status",
      "Hedera HTS & HCS, $15000, @lia, Verified",
      "Uniswap v4 Hook, $5000, @ada, Ready",
      "ENSv2 Subtree & EAC, $5000, @theo, Live",
      "Tachi BTC x402, $1750, @astra, Settled",
    ].join("\n"),
  },
];

const NO_CHANNEL = "__drive_only__";

function parseCsvTable(raw: string): { columns: string[]; rows: string[][] } {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { columns: ["Item", "Status"], rows: [["Example", "Ready"]] };
  }
  const splitRow = (line: string) => line.split(",").map((cell) => cell.trim());
  const columns = splitRow(lines[0] ?? "Item,Status");
  const rows = lines.slice(1).map((line) => {
    const cells = splitRow(line);
    return columns.map((_, idx) => cells[idx] ?? "");
  });
  return { columns, rows };
}

export function NewArtifactDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (artifactId: string) => void;
}) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const channels = useChannels(org.id);

  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<DocFormat>("document");
  const [channelId, setChannelId] = useState<string>(NO_CHANNEL);
  const [body, setBody] = useState("# Untitled Document\n\nWrite markdown notes or paste tabular CSV rows.");
  const [busy, setBusy] = useState(false);

  const joinedChannels = (channels.data ?? []).filter((c) => c.isMember);
  const channelOptions = [
    { value: NO_CHANNEL, label: "Drive only (shared with workspace)" },
    ...joinedChannels.map((c) => ({ value: c.id, label: `#${c.name}` })),
  ];

  const applyTemplate = (tpl: DocTemplate) => {
    if (tpl.title) setTitle(tpl.title);
    else setTitle("");
    setFormat(tpl.format);
    setBody(tpl.body);
    if (tpl.channelName) {
      const match = joinedChannels.find((c) => c.name === tpl.channelName);
      if (match) setChannelId(match.id);
    } else {
      setChannelId(NO_CHANNEL);
    }
  };

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.show("Enter a document title first.", "error");
      return;
    }
    setBusy(true);
    try {
      const content: ArtifactContent =
        format === "table"
          ? { kind: "table", ...parseCsvTable(body) }
          : { kind: "document", markdown: body };
      const created = await api.artifacts.create(org.id, {
        title: cleanTitle,
        channelId: channelId === NO_CHANNEL ? null : channelId,
        content,
      });
      await qc.invalidateQueries({ queryKey: keys.artifacts(org.id) });
      toast.show(`Created "${created.title}"`);
      setTitle("");
      onOpenChange(false);
      onCreated(created.id);
    } catch (err) {
      toast.show(errorText(t, err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width={620}
      title="New Drive Document"
      subtitle="Create a markdown spec or CSV table linked directly to an ETHGlobal channel."
      closeLabel={t("common.close")}
    >
      <DialogBody>
        <div className="drive-new-doc__templates" role="group" aria-label="ETHGlobal document templates">
          {DOC_TEMPLATES.map((tpl) => (
            <Button
              key={tpl.id}
              size="sm"
              variant="ghost"
              type="button"
              data-testid={`drive-tpl-${tpl.id}`}
              onClick={() => applyTemplate(tpl)}
            >
              {tpl.label}
            </Button>
          ))}
        </div>

        <div className="drive-new-doc__form">
          <div className="drive-new-doc__grid">
            <Field label="Title" id="drive-new-doc-title">
              <Input
                id="drive-new-doc-title"
                value={title}
                placeholder="e.g. ENSv2 Mainnet Checklist"
                onChange={(e) => setTitle(e.target.value)}
                data-testid="drive-new-doc-title"
              />
            </Field>
            <Field label="Channel" id="drive-new-doc-channel">
              <Select
                size="md"
                aria-label="Target channel"
                value={channelId}
                options={channelOptions}
                onValueChange={setChannelId}
              />
            </Field>
          </div>

          <Field label="Format" id="drive-new-doc-format">
            <Segmented
              value={format}
              onValueChange={setFormat}
              label="Document format"
              options={[
                { value: "document", label: "Document (Markdown)" },
                { value: "table", label: "Table (CSV)" },
              ]}
            />
          </Field>

          <Field label={format === "table" ? "CSV rows (header first)" : "Markdown content"} id="drive-new-doc-body">
            <Textarea
              id="drive-new-doc-body"
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              data-testid="drive-new-doc-body"
            />
          </Field>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={() => onOpenChange(false)} disabled={busy}>
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={busy}
          disabled={busy || title.trim().length === 0}
          onClick={() => void handleSubmit()}
          data-testid="drive-new-doc-submit"
        >
          Create Doc
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
