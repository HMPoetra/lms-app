"use client";

import React, { useEffect } from "react";

const TRUSTED_SCRIPT_PREFIXES = ["/_next/", "_next/", "/mediapipe/", "blob:"];
const TRUSTED_SCRIPT_ORIGINS = ["https://www.youtube.com/iframe_api", "https://www.youtube.com/s/player/"];
const DANGEROUS_URL_SCHEME_RE = /^\s*(?:javascript|vbscript|data\s*:\s*text\/html)/i;
const DANGEROUS_INLINE_CODE_RE = /(?:document\.cookie|eval\s*\(|new\s+Function\s*\(|fromCharCode)/i;

function isTrustedScriptSrc(src: string): boolean {
  if (!src) return false;
  if (TRUSTED_SCRIPT_PREFIXES.some((p) => src.startsWith(p))) return true;
  if (typeof window !== "undefined") {
    const origin = window.location.origin;
    if (TRUSTED_SCRIPT_PREFIXES.some((p) => src.startsWith(`${origin}${p}`))) {
      return true;
    }
  }
  return TRUSTED_SCRIPT_ORIGINS.some((prefix) => src.startsWith(prefix));
}

function scrubNodeIfInjected(node: Element): void {
  const tag = node.tagName.toUpperCase();

  if (tag === "SCRIPT") {
    const src = (node.getAttribute("src") || "").trim();
    if (src && !isTrustedScriptSrc(src)) {
      node.setAttribute("type", "blocked/injected");
      node.remove();
      return;
    }
    const text = node.textContent || "";
    const trimmed = text.trimStart();
    const isNextRuntimeStream =
      trimmed.startsWith("self.__next_f") ||
      trimmed.startsWith("(self.__next_f") ||
      trimmed.startsWith("$RC=") ||
      trimmed.startsWith("$RS=");
    if (!src && !isNextRuntimeStream && DANGEROUS_INLINE_CODE_RE.test(text)) {
      node.setAttribute("type", "blocked/injected");
      node.remove();
      return;
    }
  }

  if (tag === "IFRAME" || tag === "OBJECT" || tag === "EMBED") {
    const src = (node.getAttribute("src") || node.getAttribute("data") || "").trim();
    if (src && DANGEROUS_URL_SCHEME_RE.test(src)) {
      node.remove();
      return;
    }
  }

  // Strip injected inline DOM event attributes (e.g. onerror, onload, onmouseover)
  if (node.hasAttributes()) {
    const attrs = Array.from(node.attributes);
    for (const attr of attrs) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") && name.length > 2) {
        node.removeAttribute(attr.name);
      } else if (
        (name === "href" || name === "src" || name === "xlink:href") &&
        DANGEROUS_URL_SCHEME_RE.test(attr.value)
      ) {
        node.removeAttribute(attr.name);
      }
    }
  }
}

/**
 * Runtime DOM anti-injection guard neutralizing unexpected injected scripts,
 * unsafe iframe/object vectors, and inline HTML event handler attributes.
 */
export const PageSecurityShield: React.FC = () => {
  useEffect(() => {
    if (typeof window === "undefined" || typeof MutationObserver === "undefined") return;

    const scanElementSubtree = (el: Element) => {
      scrubNodeIfInjected(el);
      const children = el.querySelectorAll("script, iframe, object, embed, [href], [src]");
      children.forEach((c) => scrubNodeIfInjected(c));
    };

    const observer = new MutationObserver((mutations) => {
      for (const mut of mutations) {
        if (mut.type === "childList") {
          mut.addedNodes.forEach((added) => {
            if (added.nodeType === Node.ELEMENT_NODE) {
              scanElementSubtree(added as Element);
            }
          });
        } else if (mut.type === "attributes" && mut.target.nodeType === Node.ELEMENT_NODE) {
          scrubNodeIfInjected(mut.target as Element);
        }
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "href", "data", "onload", "onerror", "onclick", "onmouseover"],
    });

    return () => observer.disconnect();
  }, []);

  return null;
};
