import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import type { InterruptReason } from "../../types/focus";
import { InterruptReasonsView } from "../InterruptReasonsView";

const SAMPLE_REASONS: InterruptReason[] = [
  {
    id: "r1",
    name: "临时会议",
    createdAtMs: 1000,
    archivedAtMs: null,
    sortOrder: 0,
  },
  {
    id: "r2",
    name: "突发消息",
    createdAtMs: 1001,
    archivedAtMs: null,
    sortOrder: 1,
  },
  {
    id: "r3",
    name: "设备电量不足",
    createdAtMs: 900,
    archivedAtMs: 2000,
    sortOrder: 2,
  },
];

describe("InterruptReasonsView", () => {
  it("renders empty state with primary create CTA", () => {
    const bridge = createMockBridge({ empty: true });
    render(
      <InterruptReasonsView
        bridge={bridge}
        reasons={[]}
        onCreateReason={vi.fn()}
        onUpdateReason={vi.fn()}
        onArchiveReason={vi.fn()}
        onReorderReasons={vi.fn()}
        onDeleteReason={vi.fn()}
      />
    );

    expect(screen.getByText("还没有自定义早退原因")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建原因" })).toBeInTheDocument();
  });

  it("supports create, rename, archive fold restore, sort toggle, and delete confirmation", async () => {
    const bridge = createMockBridge({ empty: true });
    const onCreate = vi.fn().mockResolvedValue(SAMPLE_REASONS[0]);
    const onUpdate = vi.fn().mockResolvedValue(SAMPLE_REASONS[0]);
    const onArchive = vi.fn().mockResolvedValue(SAMPLE_REASONS[0]);
    const onDelete = vi.fn().mockResolvedValue(undefined);

    render(
      <InterruptReasonsView
        bridge={bridge}
        reasons={SAMPLE_REASONS}
        previewStateOverride={null}
        onCreateReason={onCreate}
        onUpdateReason={onUpdate}
        onArchiveReason={onArchive}
        onReorderReasons={vi.fn()}
        onDeleteReason={onDelete}
      />
    );

    expect(screen.getByText("使用中 · 2/12")).toBeInTheDocument();
    expect(screen.getByText("临时会议")).toBeInTheDocument();

    // Sort mode toggle exposes drag handles
    fireEvent.click(screen.getByRole("button", { name: "排序" }));
    expect(screen.getByRole("button", { name: "拖动排序 临时会议" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "完成" }));

    // Edit dialog
    fireEvent.click(screen.getByRole("button", { name: "编辑早退原因 临时会议" }));
    fireEvent.change(screen.getByLabelText("原因名称"), {
      target: { value: "临时拉会" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith("r1", "临时拉会");
    });

    // Archive active item
    fireEvent.click(screen.getByRole("button", { name: "归档早退原因 突发消息" }));
    await waitFor(() => {
      expect(onArchive).toHaveBeenCalledWith("r2", true);
    });

    // Expand archived section & restore
    fireEvent.click(screen.getByRole("button", { name: "已归档 · 1" }));
    fireEvent.click(screen.getByRole("button", { name: "恢复早退原因 设备电量不足" }));
    await waitFor(() => {
      expect(onArchive).toHaveBeenCalledWith("r3", false);
    });

    // Delete with confirmation dialog
    fireEvent.click(screen.getByRole("button", { name: "删除早退原因 临时会议" }));
    expect(screen.getByText("删除这项早退原因？")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledWith("r1");
    });

    // Create dialog
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    fireEvent.change(screen.getByLabelText("原因名称"), {
      target: { value: "接快递" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建" }));
    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith("接快递");
    });
  });

  it("disables creation when active list reaches 12 and renders error state", () => {
    const bridge = createMockBridge({ empty: true });
    const full: InterruptReason[] = Array.from({ length: 12 }, (_, i) => ({
      id: `r-${i}`,
      name: `原因${i + 1}`,
      createdAtMs: 1000 + i,
      archivedAtMs: null,
      sortOrder: i,
    }));

    const { rerender } = render(
      <InterruptReasonsView
        bridge={bridge}
        reasons={full}
        previewStateOverride={null}
        onCreateReason={vi.fn()}
        onUpdateReason={vi.fn()}
        onArchiveReason={vi.fn()}
        onReorderReasons={vi.fn()}
        onDeleteReason={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "新建" })).toBeDisabled();
    expect(screen.getByText(/已达 12 个活跃上限/)).toBeInTheDocument();

    rerender(
      <InterruptReasonsView
        bridge={bridge}
        reasons={[]}
        previewStateOverride="error"
        onCreateReason={vi.fn()}
        onUpdateReason={vi.fn()}
        onArchiveReason={vi.fn()}
        onReorderReasons={vi.fn()}
        onDeleteReason={vi.fn()}
        onReload={vi.fn()}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("暂时无法读取本地早退原因");
  });
});
