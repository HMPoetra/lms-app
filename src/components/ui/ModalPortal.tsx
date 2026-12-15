"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type ModalPortalProps = React.HTMLAttributes<HTMLDivElement> & {
  open?: boolean;
  onClose?: () => void;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  zIndex?: number;
  unbounded?: boolean;
  scrollInContent?: boolean;
};

const activeModalClosers: Array<(() => void) | null> = [];
let scrollLockCount = 0;
let previousBodyOverflow = "";

const handleModalKeyDown = (event: KeyboardEvent) => {
  if (event.key !== "Escape") return;
  const closeTopModal = activeModalClosers[activeModalClosers.length - 1];
  if (closeTopModal === undefined) return;
  if (!closeTopModal) {
    event.stopPropagation();
    return;
  }
  event.stopPropagation();
  closeTopModal();
};

export const ModalPortal: React.FC<ModalPortalProps> = ({
  open = true,
  onClose,
  closeOnBackdrop = false,
  closeOnEscape = true,
  zIndex = 50,
  unbounded = false,
  scrollInContent = false,
  className,
  onClick,
  children,
  ...attributes
}) => {
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  const onClickRef = useRef(onClick);
  const backdropRef = useRef<HTMLDivElement>(null);
  const hasCloseHandler = Boolean(onClose || onClick);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    onCloseRef.current = onClose;
    onClickRef.current = onClick;
  }, [onClose, onClick]);

  useEffect(() => {
    if (!open) return;

    if (scrollLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      document.addEventListener("keydown", handleModalKeyDown);
    }

    scrollLockCount += 1;
    const canClose = closeOnEscape && hasCloseHandler;
    const closeModal = canClose
      ? () => {
          if (onCloseRef.current) {
            onCloseRef.current();
          } else if (onClickRef.current) {
            backdropRef.current?.click();
          }
        }
      : null;
    activeModalClosers.push(closeModal);

    return () => {
      const closerIndex = activeModalClosers.lastIndexOf(closeModal);
      if (closerIndex >= 0) activeModalClosers.splice(closerIndex, 1);
      scrollLockCount = Math.max(0, scrollLockCount - 1);

      if (scrollLockCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
        document.removeEventListener("keydown", handleModalKeyDown);
      }
    };
  }, [open, closeOnEscape, hasCloseHandler]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      {...attributes}
      ref={backdropRef}
      className={`fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center ${unbounded ? "p-0 overflow-hidden" : "p-3 sm:p-5 overflow-hidden"} ${className || ""}`}
      style={{ ...attributes.style, zIndex }}
      onClick={(event) => {
        onClick?.(event);
        if (
          !event.defaultPrevented &&
          event.target === event.currentTarget &&
          closeOnBackdrop
        ) {
          onClose?.();
        }
      }}
    >
      {unbounded || scrollInContent ? (
        children
      ) : (
        <div className="w-full max-w-[calc(100vw-1.5rem)] sm:max-w-[calc(100vw-2.5rem)] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] overflow-y-auto flex justify-center">
          {children}
        </div>
      )}
    </div>,
    document.body
  );
};
