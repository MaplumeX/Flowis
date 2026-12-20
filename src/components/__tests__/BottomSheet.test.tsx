import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ANDROID_BACK_EVENT } from "../../hooks/useAndroidBack";
import { BottomSheet } from "../BottomSheet";

describe("BottomSheet", () => {
  it("renders dialog when open and hides content when closed", () => {
    const { rerender } = render(
      <BottomSheet open={false} onClose={vi.fn()} title="测试抽屉">
        <p>抽屉内容</p>
      </BottomSheet>
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <BottomSheet open onClose={vi.fn()} title="测试抽屉">
        <p>抽屉内容</p>
      </BottomSheet>
    );

    const dialog = screen.getByRole("dialog", { name: "测试抽屉" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("抽屉内容")).toBeInTheDocument();
  });

  it("dismisses on Android back event and Escape key", () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="返回测试">
        <p>内容</p>
      </BottomSheet>
    );

    window.dispatchEvent(new CustomEvent(ANDROID_BACK_EVENT));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("respects dismissDisabled on scrim click and back event", () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} dismissDisabled title="锁定抽屉">
        <p>保存中</p>
      </BottomSheet>
    );

    window.dispatchEvent(new CustomEvent(ANDROID_BACK_EVENT));
    expect(onClose).not.toHaveBeenCalled();

    const scrim = screen.getByRole("dialog").firstElementChild as HTMLElement;
    fireEvent.click(scrim);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("delegates to CenterDialog on wide desktop viewports (>= 768px)", () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({
        matches: query.includes("min-width: 768px"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;

    try {
      render(
        <BottomSheet open onClose={vi.fn()} title="桌面居中确认">
          <p>确认内容</p>
        </BottomSheet>
      );

      expect(screen.getByRole("dialog", { name: "桌面居中确认" })).toBeInTheDocument();
      expect(document.querySelector(".dialog-panel")).toBeInTheDocument();
      expect(document.querySelector(".sheet-panel")).not.toBeInTheDocument();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});
