import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PendingApprovalTray } from "./PendingApprovalTray";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
    i18n: { language: "en", resolvedLanguage: "en" },
  }),
}));

afterEach(() => {
  cleanup();
});

describe("PendingApprovalTray", () => {
  it("renders tool title, summary, jump-to-timeline, and approval actions", () => {
    const onApprove = vi.fn();
    const onApproveSession = vi.fn();
    const onJumpToTimeline = vi.fn();
    const onDeny = vi.fn();

    render(
      <PendingApprovalTray
        approvalId="appr-1"
        kind="tool"
        toolTitle="Bash"
        toolSubject="cargo test -p server"
        isSubmitting={false}
        isTimedOut={false}
        onApprove={onApprove}
        onApproveSession={onApproveSession}
        onDeny={onDeny}
        onJumpToTimeline={onJumpToTimeline}
      />,
    );

    expect(screen.getByText("Bash")).toBeTruthy();
    const subjectEl = screen.getByTestId("pending-approval-subject");
    expect(subjectEl.textContent).toBe("cargo test -p server");
    expect(subjectEl.className).toContain("block");
    expect(subjectEl.className).toContain("w-full");
    expect(subjectEl.className).toContain("truncate");

    fireEvent.click(screen.getByText("Timeline"));
    expect(onJumpToTimeline).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("conversation.actions.approveSession"));
    expect(onApproveSession).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("conversation.actions.approve"));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("handles inline deny & steer flow with Enter, Escape, and empty Deny now", () => {
    const onDeny = vi.fn();
    render(
      <PendingApprovalTray
        approvalId="appr-2"
        kind="tool"
        toolTitle="Bash"
        toolSubject="cargo test --workspace"
        isSubmitting={false}
        isTimedOut={false}
        onApprove={vi.fn()}
        onDeny={onDeny}
      />,
    );

    fireEvent.click(screen.getByText("Deny / Steer…"));
    fireEvent.click(screen.getByText("Deny now"));
    expect(onDeny).toHaveBeenLastCalledWith(undefined);

    const textarea = screen.getByPlaceholderText(
      "Optional reason or new direction for the agent (Enter to send)…",
    );
    fireEvent.change(textarea, {
      target: { value: "Run only services crate" },
    });
    expect(screen.getByText("Deny & Steer")).toBeTruthy();

    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    expect(onDeny).toHaveBeenLastCalledWith("Run only services crate");

    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(
      screen.queryByPlaceholderText(
        "Optional reason or new direction for the agent (Enter to send)…",
      ),
    ).toBeNull();
  });

  it("opens and appends externalFeedbackDraft in plan approval mode", () => {
    const onDeny = vi.fn();
    render(
      <PendingApprovalTray
        approvalId="appr-plan"
        kind="plan"
        toolTitle="Implementation Plan"
        toolSubject="4 mục · 86 dòng"
        isSubmitting={false}
        isTimedOut={false}
        externalFeedbackDraft={{
          nonce: 1,
          text: '> Góp ý mục "Pha 2":\nGiữ nguyên API cũ',
        }}
        onApprove={vi.fn()}
        onDeny={onDeny}
        onOpenWorkbench={vi.fn()}
      />,
    );

    const textarea = screen.getByPlaceholderText(
      "Describe what to revise in the plan (Enter to send)…",
    ) as HTMLTextAreaElement;
    expect(textarea.value).toContain('> Góp ý mục "Pha 2":');

    fireEvent.click(screen.getByText("conversation.actions.submitFeedback"));
    expect(onDeny).toHaveBeenCalledWith(
      '> Góp ý mục "Pha 2":\nGiữ nguyên API cũ',
    );
  });

  it("renders persistent git confirmation with queueBadge and non-timeout actions", () => {
    const onApprove = vi.fn();
    const onViewGitDiff = vi.fn();
    render(
      <PendingApprovalTray
        approvalId="git-1"
        kind="git"
        toolTitle="merge_issue"
        queueBadge="1/3"
        gitAction={{
          action: "merge",
          issueId: "iss-1",
          issueKey: "HK-55",
          workspaceId: "ws-1",
          branch: "hk/55-branch",
          destination: "main",
          headSha: "abc123456789",
          pushAfter: true,
        }}
        isSubmitting={false}
        isTimedOut={false}
        onApprove={onApprove}
        onDeny={vi.fn()}
        onViewGitDiff={onViewGitDiff}
      />,
    );

    expect(screen.getByTestId("pending-git-queue-badge").textContent).toBe(
      "1/3",
    );
    expect(screen.getByText("HK-55")).toBeTruthy();
    fireEvent.click(screen.getByText("Xem diff"));
    expect(onViewGitDiff).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Xác nhận & Merge"));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });
});
