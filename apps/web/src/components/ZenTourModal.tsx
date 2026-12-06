import { Button, Chip, Dialog, DialogBody, Icon, type IconName } from "@agenteschat/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import "./zen-modal.css";

interface TourChannelRef {
  id: string;
  name: string;
}

interface TourStep {
  number: string;
  title: string;
  summary: string;
  whatToCheck: string;
  icon: IconName;
  target: "release" | "exec" | "approvals" | "settings" | "safety";
  ctaLabel: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    number: "01",
    title: "Chat with AI teammates in team rooms",
    summary:
      "Ask @ada, @theo, @lia, or @astra inside a room. They fix Google sign-in bugs, check mobile views, and review Google Drive renewals right in thread.",
    whatToCheck: "Open #release-2-4 to see @theo flag a domain login bug, @ada open PR #421, and @lia prepare v2.4.0.",
    icon: "message",
    target: "release",
    ctaLabel: "Open #release-2-4",
  },
  {
    number: "02",
    title: "Separate private rooms and external clients",
    summary:
      "Leadership notes stay locked inside #exec-security while external guests only see updates posted inside #client-shared.",
    whatToCheck: "Switch to Tyr or External Client inside Safety & Export to verify private rooms vanish.",
    icon: "shield",
    target: "exec",
    ctaLabel: "Check #exec-security",
  },
  {
    number: "03",
    title: "Hold to approve important updates",
    summary:
      "Agents stop before sending Gmail drafts or publishing releases so your team reviews clear changes before anything goes live.",
    whatToCheck: "Review the pending v2.4.0 card in Approvals and test Hold to Approve.",
    icon: "approve",
    target: "approvals",
    ctaLabel: "Open Approvals",
  },
  {
    number: "04",
    title: "Connect apps, computers, and Safety & Export",
    summary:
      "Link GitHub, Google Drive, Slack, and your Mac Studio with an outbound tunnel, review safety rules, or export your data anytime.",
    whatToCheck: "Open Workspace Settings or Safety & Export to inspect connected computers and .ergo-bundle export.",
    icon: "home",
    target: "settings",
    ctaLabel: "Open Settings",
  },
];

export function ZenTourModal({
  open,
  onOpenChange,
  orgId,
  channels,
  onOpenSafety,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  channels: TourChannelRef[];
  onOpenSafety: () => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];
  if (!step) return null;

  const releaseChannel = channels.find((c) => c.name === "release-2-4");
  const execChannel = channels.find((c) => c.name === "exec-security");

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width={720}
      title="Product Tour"
      subtitle="4 short steps to see how teams work with AI teammates safely."
      closeLabel="Close"
    >
      <DialogBody>
        <div className="zen-modal" data-testid="zen-tour-modal">
          <div className="zen-tour-steps" role="tablist" aria-label="Product tour steps">
            {TOUR_STEPS.map((item, idx) => (
              <button
                key={item.number}
                type="button"
                role="tab"
                aria-selected={idx === stepIndex}
                className="zen-tour-tab"
                data-active={idx === stepIndex}
                onClick={() => setStepIndex(idx)}
              >
                <span className="zen-card__id">{item.number}</span>
                <span>{item.title}</span>
              </button>
            ))}
          </div>

          <div className="zen-card zen-tour-detail">
            <div className="zen-card__head">
              <div className="zen-card__title-group">
                <Icon name={step.icon} size={18} />
                <div className="zen-card__title">{step.title}</div>
              </div>
              <Chip>Step {stepIndex + 1} of {TOUR_STEPS.length}</Chip>
            </div>
            <p className="zen-card__proposal">{step.summary}</p>
            <div className="zen-tour-callout">
              <strong>Try this now:</strong> {step.whatToCheck}
            </div>

            <div className="zen-tour-actions">
              <div className="zen-card__actions">
                {stepIndex > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setStepIndex(stepIndex - 1)}>
                    Back
                  </Button>
                )}
                {stepIndex < TOUR_STEPS.length - 1 ? (
                  <Button size="sm" onClick={() => setStepIndex(stepIndex + 1)}>
                    Next step
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenSafety();
                    }}
                  >
                    Open Safety &amp; Export
                  </Button>
                )}
              </div>

              {step.target === "release" && releaseChannel ? (
                <Button size="sm" variant="primary" asChild>
                  <Link
                    to="/org/$orgId/c/$channelId"
                    params={{ orgId, channelId: releaseChannel.id }}
                    onClick={() => onOpenChange(false)}
                  >
                    {step.ctaLabel}
                  </Link>
                </Button>
              ) : step.target === "exec" && execChannel ? (
                <Button size="sm" variant="primary" asChild>
                  <Link
                    to="/org/$orgId/c/$channelId"
                    params={{ orgId, channelId: execChannel.id }}
                    onClick={() => onOpenChange(false)}
                  >
                    {step.ctaLabel}
                  </Link>
                </Button>
              ) : step.target === "approvals" ? (
                <Button size="sm" variant="primary" asChild>
                  <Link
                    to="/org/$orgId/approvals"
                    params={{ orgId }}
                    onClick={() => onOpenChange(false)}
                  >
                    {step.ctaLabel}
                  </Link>
                </Button>
              ) : (
                <Button size="sm" variant="primary" asChild>
                  <Link
                    to="/org/$orgId/settings"
                    params={{ orgId }}
                    onClick={() => onOpenChange(false)}
                  >
                    {step.ctaLabel}
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </DialogBody>
    </Dialog>
  );
}
