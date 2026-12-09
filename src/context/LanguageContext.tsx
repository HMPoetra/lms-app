"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AppLanguage,
  translateIdToEn,
  UI_MESSAGES,
  UIMessageKey,
} from "@/lib/i18n-dictionary";

const STORAGE_KEY = "megavision_lms_lang_v1";

interface LanguageContextValue {
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  toggleLanguage: () => void;
  t: (key: UIMessageKey) => string;
  tr: (idText: string, enText?: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "CODE",
  "PRE",
  "TEXTAREA",
  "SVG",
]);
type CachedTranslation = {
  idRaw: string;
  enVal: string;
};

const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label"] as const;

function isTranslatableInputValue(el: Element): el is HTMLInputElement {
  if (el.tagName !== "INPUT") return false;
  const inputType = ((el as HTMLInputElement).type || "").toLowerCase();
  return inputType === "button" || inputType === "submit" || inputType === "reset";
}

function shouldSkipNode(node: Node | null): boolean {
  let cur: Node | null = node;
  while (cur && cur !== document.body) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as Element;
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (el.getAttribute("data-no-translate") === "true") return true;
    }
    cur = cur.parentNode;
  }
  return false;
}

function shouldSkipAttrTarget(el: Element): boolean {
  if (el.tagName !== "TEXTAREA" && SKIP_TAGS.has(el.tagName)) return true;
  if (el.getAttribute("data-no-translate") === "true") return true;
  return shouldSkipNode(el.parentNode);
}

/**
 * Safely translates existing Indonesian UI text nodes and attributes to English
 * when `language === "en"` and restores exact original strings when switching back
 * to `language === "id"`, without removing or replacing React-owned DOM elements.
 */
function DomTranslationBridge({ language }: { language: AppLanguage }) {
  const originalTextMapRef = useRef<WeakMap<Text, CachedTranslation>>(
    new WeakMap()
  );
  const originalAttrMapRef = useRef<
    WeakMap<Element, Map<string, CachedTranslation>>
  >(new WeakMap());
  const trackedTextsRef = useRef<Set<Text>>(new Set());
  const trackedElsRef = useRef<Set<Element>>(new Set());
  const isApplyingRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);

  const applyToSubtree = useCallback(
    (root: Node, targetLang: AppLanguage) => {
      if (typeof document === "undefined" || !root) return;
      isApplyingRef.current = true;
      try {
        const textMap = originalTextMapRef.current;
        const attrMap = originalAttrMapRef.current;

        if (targetLang === "id") {
          trackedTextsRef.current.forEach((textNode) => {
            if (!textNode.isConnected) {
              trackedTextsRef.current.delete(textNode);
              textMap.delete(textNode);
              return;
            }
            const saved = textMap.get(textNode);
            if (saved && textNode.nodeValue === saved.enVal) {
              textNode.nodeValue = saved.idRaw;
            }
            textMap.delete(textNode);
            trackedTextsRef.current.delete(textNode);
          });
          trackedElsRef.current.forEach((el) => {
            if (!el.isConnected) {
              trackedElsRef.current.delete(el);
              attrMap.delete(el);
              return;
            }
            const saved = attrMap.get(el);
            if (saved) {
              saved.forEach((entry, attr) => {
                if (el.getAttribute(attr) === entry.enVal) {
                  el.setAttribute(attr, entry.idRaw);
                }
              });
              attrMap.delete(el);
            }
            trackedElsRef.current.delete(el);
          });
          return;
        }

        // targetLang === "en"
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let current = walker.nextNode() as Text | null;
        while (current) {
          if (!shouldSkipNode(current.parentNode)) {
            const curVal = current.nodeValue || "";
            const cached = textMap.get(current);
            if (!(cached && curVal === cached.enVal)) {
              if (curVal.trim()) {
                const translated = translateIdToEn(curVal);
                if (translated !== curVal) {
                  textMap.set(current, { idRaw: curVal, enVal: translated });
                  trackedTextsRef.current.add(current);
                  current.nodeValue = translated;
                } else if (cached) {
                  textMap.delete(current);
                  trackedTextsRef.current.delete(current);
                }
              } else if (cached) {
                textMap.delete(current);
                trackedTextsRef.current.delete(current);
              }
            }
          }
          current = walker.nextNode() as Text | null;
        }

        const elRoot =
          root.nodeType === Node.ELEMENT_NODE
            ? (root as Element)
            : document.body;
        if (elRoot && !shouldSkipAttrTarget(elRoot)) {
          const candidates = elRoot.querySelectorAll(
            "[placeholder], [title], [aria-label], input[type='button'], input[type='submit'], input[type='reset']"
          );
          const processEl = (el: Element) => {
            if (shouldSkipAttrTarget(el)) return;
            const attrs: string[] = [...TRANSLATABLE_ATTRS];
            if (isTranslatableInputValue(el)) {
              attrs.push("value");
            }
            for (const attr of attrs) {
              const curVal = el.getAttribute(attr);
              const saved = attrMap.get(el);
              const cached = saved?.get(attr);
              if (cached && curVal === cached.enVal) continue;

              if (curVal && curVal.trim()) {
                const translated = translateIdToEn(curVal);
                if (translated !== curVal) {
                  let targetMap = saved;
                  if (!targetMap) {
                    targetMap = new Map();
                    attrMap.set(el, targetMap);
                  }
                  targetMap.set(attr, { idRaw: curVal, enVal: translated });
                  trackedElsRef.current.add(el);
                  el.setAttribute(attr, translated);
                } else if (cached && saved) {
                  saved.delete(attr);
                }
              } else if (cached && saved) {
                saved.delete(attr);
              }
            }
          };
          processEl(elRoot);
          candidates.forEach(processEl);
        }
      } finally {
        isApplyingRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = language;
    applyToSubtree(document.body, language);

    if (language === "id") return;

    const schedulePass = () => {
      if (rafIdRef.current !== null) return;
      rafIdRef.current = window.requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (!isApplyingRef.current && document.body) {
          applyToSubtree(document.body, "en");
        }
      });
    };

    const observer = new MutationObserver(() => {
      if (isApplyingRef.current) return;
      schedulePass();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "aria-label", "value"],
    });

    return () => {
      observer.disconnect();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [language, applyToSubtree]);

  return null;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>("id");

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "en" || saved === "id") {
        setLanguageState(saved);
        document.documentElement.lang = saved;
      }
    } catch {
      // ignore storage errors
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && (ev.newValue === "id" || ev.newValue === "en")) {
        setLanguageState(ev.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
      document.documentElement.lang = next;
    }
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguage(language === "id" ? "en" : "id");
  }, [language, setLanguage]);

  const t = useCallback(
    (key: UIMessageKey): string => {
      return UI_MESSAGES[language][key] ?? UI_MESSAGES.id[key] ?? key;
    },
    [language]
  );

  const tr = useCallback(
    (idText: string, enText?: string): string => {
      if (language === "id") return idText;
      return enText ?? translateIdToEn(idText);
    },
    [language]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({ language, setLanguage, toggleLanguage, t, tr }),
    [language, setLanguage, toggleLanguage, t, tr]
  );

  return (
    <LanguageContext.Provider value={value}>
      <DomTranslationBridge language={language} />
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      language: "id",
      setLanguage: () => undefined,
      toggleLanguage: () => undefined,
      t: (key) => UI_MESSAGES.id[key] ?? key,
      tr: (idText) => idText,
    };
  }
  return ctx;
}
