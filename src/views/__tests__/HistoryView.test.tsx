import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { HistoryView } from "../HistoryView";

describe("HistoryView", () => {
  it("renders today/week summary, overtime badges, tag filtering, and delete confirmation", async () => {
    const bridge = createMockBridge({ empty: false });
    const tags = await bridge.listTags();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
        onUpdateTag={bridge.updateTag}
        onDeleteTag={bridge.deleteTag}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("今日专注")).toBeInTheDocument();
      expect(screen.getByText("本周累计")).toBeInTheDocument();
    });

    // Shows seeded sessions & overtime badge
    expect(screen.getByText("+13m")).toBeInTheDocument();

    // Filter to tagless sessions
    fireEvent.click(screen.getByRole("tab", { name: "无标签" }));
    await waitFor(() => {
      expect(screen.queryByText("+13m")).not.toBeInTheDocument();
    });

    // Switch back to all and delete a session through confirmation dialog
    fireEvent.click(screen.getByRole("tab", { name: "全部" }));
    await waitFor(() => {
      expect(screen.getAllByLabelText("删除这条专注记录")).toHaveLength(3);
    });

    fireEvent.click(screen.getAllByLabelText("删除这条专注记录")[0]);
    expect(screen.getByText("删除这条专注记录？")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => {
      expect(screen.getAllByLabelText("删除这条专注记录")).toHaveLength(2);
    });
  });

  it("renders empty state with CTA and hides filter bar when no sessions exist", async () => {
    const onGoToTimer = vi.fn();
    const bridge = createMockBridge({ empty: true });

    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        previewStateOverride={null}
        onUpdateTag={bridge.updateTag}
        onDeleteTag={bridge.deleteTag}
        onGoToTimer={onGoToTimer}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("还没有专注记录")).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("tablist", { name: "按标签筛选专注记录" })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "去专注" }));
    expect(onGoToTimer).toHaveBeenCalledTimes(1);
  });

  it("renders error state with reload action", () => {
    const bridge = createMockBridge({ empty: false });
    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        previewStateOverride="error"
        onUpdateTag={bridge.updateTag}
        onDeleteTag={bridge.deleteTag}
        onGoToTimer={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "暂时无法读取本地数据"
    );
    expect(
      screen.getByRole("button", { name: "重新加载" })
    ).toBeInTheDocument();
  });
});
