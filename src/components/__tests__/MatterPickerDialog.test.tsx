import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Tag } from "../../types/focus";
import { MatterPickerDialog } from "../MatterPickerDialog";

const SAMPLE_TAGS: Tag[] = [
  {
    id: "m-1",
    name: "深度阅读",
    colorKey: "sage",
    createdAtMs: 1000,
    archivedAtMs: null,
    sortOrder: 0,
  },
  {
    id: "m-2",
    name: "产品写作",
    colorKey: "amber",
    createdAtMs: 2000,
    archivedAtMs: null,
    sortOrder: 1,
  },
  {
    id: "m-archived",
    name: "已结项论文",
    colorKey: "slate",
    createdAtMs: 3000,
    archivedAtMs: 4000,
    sortOrder: 2,
  },
];

describe("MatterPickerDialog", () => {
  it("renders active matters without any creation form and hides archived matters", async () => {
    const onSelect = vi.fn();
    const onOpenManage = vi.fn();
    const onClose = vi.fn();

    render(
      <MatterPickerDialog
        open
        tags={SAMPLE_TAGS}
        selectedTagId="m-1"
        onSelect={onSelect}
        onOpenManage={onOpenManage}
        onClose={onClose}
      />
    );

    expect(screen.getByRole("dialog", { name: "选择事项" })).toBeInTheDocument();
    expect(screen.getByText("无事项")).toBeInTheDocument();
    expect(screen.getByText("深度阅读")).toBeInTheDocument();
    expect(screen.getByText("产品写作")).toBeInTheDocument();
    expect(screen.queryByText("已结项论文")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "产品写作" }));
    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith("m-2");
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("shows empty guidance when only archived matters exist and navigates to management", () => {
    const onOpenManage = vi.fn();
    const onClose = vi.fn();

    render(
      <MatterPickerDialog
        open
        tags={[SAMPLE_TAGS[2]]}
        selectedTagId={null}
        onSelect={vi.fn()}
        onOpenManage={onOpenManage}
        onClose={onClose}
      />
    );

    expect(screen.getByText("还没有进行中的事项")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "前往事项管理" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenManage).toHaveBeenCalledTimes(1);
  });

  it("dismisses on Escape key and supports top-right manage jump", () => {
    const onOpenManage = vi.fn();
    const onClose = vi.fn();

    render(
      <MatterPickerDialog
        open
        tags={SAMPLE_TAGS}
        selectedTagId={null}
        onSelect={vi.fn()}
        onOpenManage={onOpenManage}
        onClose={onClose}
      />
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "管理" }));
    expect(onOpenManage).toHaveBeenCalledTimes(1);
  });
});
