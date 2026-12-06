import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatTodoList } from "./ChatTodoList";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key === "conversation.updatedTodos" ? "Đã cập nhật todo" : key,
  }),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SAMPLE_TODOS = [
  { content: "Inspect codebase via CodeMap", status: "completed" },
  { content: "Review UI skills and baselines", status: "in_progress" },
  { content: "Write technical plan.md", status: "pending" },
  { content: "Build interactive mockup.html", status: "pending" },
  { content: "Verify screenshots across viewports", status: "pending" },
];

describe("ChatTodoList", () => {
  it("renders orbital ring header, progress rail, Mini Hex Beacon, inline strikethrough, and no top border on list", () => {
    const { container } = render(
      <ChatTodoList todos={SAMPLE_TODOS} expanded updateCount={2} />,
    );

    const ringArc = screen.getByTestId("todo-header-ring-arc");
    const circumference = +(2 * Math.PI * 6.2).toFixed(2);
    const expectedOffset = +(circumference * 0.8).toFixed(2);
    expect(ringArc.getAttribute("stroke-dashoffset")).toBe(
      String(expectedOffset),
    );

    const railFill = screen.getByTestId("todo-progress-fill");
    expect(railFill.style.width).toBe("20%");
    expect(railFill.className).toContain("is-active");

    expect(
      screen.getAllByTestId("todo-mini-hex-beacon").length,
    ).toBeGreaterThan(0);

    const strikeEl = screen.getByTestId("todo-strike-text");
    expect(strikeEl.textContent).toBe("Inspect codebase via CodeMap");
    expect(strikeEl.className).toContain("hd-todo-strike");
    expect(strikeEl.parentElement?.className).toContain("flex-1");
    expect(strikeEl.parentElement?.className).not.toContain("hd-todo-strike");

    const listEl = container.querySelector("ul");
    expect(listEl?.className).not.toContain("border-t");
  });

  it("animates newly completed step for 360ms and switches header ring to done at 100%", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
      <ChatTodoList
        todos={[
          { content: "Step 1", status: "in_progress" },
          { content: "Step 2", status: "pending" },
        ]}
        expanded
      />,
    );

    rerender(
      <ChatTodoList
        todos={[
          { content: "Step 1", status: "completed" },
          { content: "Step 2", status: "in_progress" },
        ]}
        expanded
      />,
    );

    const items = container.querySelectorAll("li");
    expect(items[0]?.className).toContain("is-just-completed");
    expect(items[1]?.className).not.toContain("is-just-completed");

    act(() => {
      vi.advanceTimersByTime(360);
    });
    expect(items[0]?.className).not.toContain("is-just-completed");

    rerender(
      <ChatTodoList
        todos={[
          { content: "Step 1", status: "completed" },
          { content: "Step 2", status: "completed" },
        ]}
        expanded
      />,
    );

    expect(screen.getByTestId("todo-header-ring-done")).toBeTruthy();
    expect(screen.queryByTestId("todo-header-ring")).toBeNull();
    expect(screen.getByTestId("todo-progress-fill").className).toContain(
      "is-done",
    );
  });
});
