import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import type { Tag } from "../../types/focus";
import { MattersView } from "../MattersView";

function Harness({ empty = false }: { empty?: boolean }) {
  const [bridge] = useState(() => createMockBridge({ empty }));
  const [tags, setTags] = useState<Tag[]>(() =>
    empty
      ? []
      : [
          {
            id: "tag-reading",
            name: "深度阅读",
            colorKey: "sage",
            createdAtMs: 1000,
            archivedAtMs: null,
            sortOrder: 0,
          },
          {
            id: "tag-writing",
            name: "产品写作",
            colorKey: "amber",
            createdAtMs: 2000,
            archivedAtMs: null,
            sortOrder: 1,
          },
        ]
  );

  return (
    <MattersView
      bridge={bridge}
      tags={tags}
      previewStateOverride={null}
      onCreateTag={async (name, colorKey) => {
        const created = await bridge.createTag(name, colorKey);
        setTags((prev) => [...prev, created]);
        return created;
      }}
      onUpdateTag={async (id, name, colorKey) => {
        const updated = await bridge.updateTag(id, name, colorKey);
        setTags((prev) => prev.map((t) => (t.id === id ? updated : t)));
        return updated;
      }}
      onArchiveTag={async (id, archived) => {
        const updated = await bridge.setTagArchived(id, archived);
        setTags((prev) => prev.map((t) => (t.id === id ? updated : t)));
        return updated;
      }}
      onReorderTags={async (ids) => {
        const next = await bridge.reorderTags(ids);
        setTags(next);
        return next;
      }}
      onDeleteTag={async (id) => {
        await bridge.deleteTag(id);
        setTags((prev) => prev.filter((t) => t.id !== id));
      }}
    />
  );
}

describe("MattersView", () => {
  it("supports creating, editing, archiving/restoring, sort mode toggle, and confirmed deletion", async () => {
    render(<Harness />);

    expect(screen.getByText("进行中 · 2")).toBeInTheDocument();

    // Create a matter via centered dialog
    fireEvent.click(screen.getByRole("button", { name: "新建事项" }));
    expect(screen.getByRole("dialog", { name: "新建事项" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("事项名称"), {
      target: { value: "英语听力" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建" }));

    await waitFor(() => {
      expect(screen.getByText("英语听力")).toBeInTheDocument();
      expect(screen.getByText("进行中 · 3")).toBeInTheDocument();
    });

    // Edit matter name via centered dialog
    fireEvent.click(screen.getByRole("button", { name: "编辑事项 深度阅读" }));
    expect(screen.getByRole("dialog", { name: "编辑事项" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("事项名称"), {
      target: { value: "精读论文" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByText("精读论文")).toBeInTheDocument();
    });

    // Toggle sort mode exposes drag handles and hides edit/delete icons
    fireEvent.click(screen.getByRole("button", { name: "排序" }));
    expect(screen.getByText("按住右侧手柄拖动调整顺序")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "拖动排序 精读论文" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "完成" }));

    // Archive a matter, expand collapsed archived section, and restore it
    fireEvent.click(screen.getByRole("button", { name: "归档事项 产品写作" }));
    await waitFor(() => {
      expect(screen.getByText("已归档 · 1")).toBeInTheDocument();
    });
    expect(screen.queryByText("产品写作")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /已归档 · 1/ }));
    expect(screen.getByText("产品写作")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "恢复事项 产品写作" }));
    await waitFor(() => {
      expect(screen.queryByText(/已归档/)).not.toBeInTheDocument();
      expect(screen.getByText("进行中 · 3")).toBeInTheDocument();
    });

    // Delete with confirmation dialog
    fireEvent.click(screen.getByRole("button", { name: "删除事项 英语听力" }));
    expect(screen.getByRole("dialog", { name: "删除这项事项？" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => {
      expect(screen.queryByText("英语听力")).not.toBeInTheDocument();
      expect(screen.getByText("进行中 · 2")).toBeInTheDocument();
    });
  });

  it("renders empty state with primary create CTA and error state with reload", () => {
    const { rerender } = render(<Harness empty />);
    expect(screen.getByText("还没有专注事项")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "新建事项" })
    ).toBeInTheDocument();

    const onReload = vi.fn();
    const bridge = createMockBridge({ empty: false });
    rerender(
      <MattersView
        bridge={bridge}
        tags={[]}
        previewStateOverride="error"
        onCreateTag={bridge.createTag}
        onUpdateTag={bridge.updateTag}
        onArchiveTag={bridge.setTagArchived}
        onReorderTags={bridge.reorderTags}
        onDeleteTag={bridge.deleteTag}
        onReload={onReload}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("暂时无法读取本地事项数据");
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });
});
