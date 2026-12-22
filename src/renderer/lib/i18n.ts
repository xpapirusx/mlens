import { useCallback } from "react";
import { create } from "zustand";
import type { AppLanguage } from "@shared/types";
import { RU } from "./i18n-ru";

export type TranslationVars = Record<string, string | number>;
export type TranslationValue = string | ((vars: TranslationVars) => string);
export type TranslationDictionary = Record<string, TranslationValue>;

/**
 * Tiny renderer-side i18n layer for UI chrome (settings, tooltips, dialogs,
 * labels). Kubernetes object names, fields, statuses and kind labels are data
 * and must never pass through here.
 *
 * English is the source language and the default; the Russian dictionary is
 * keyed by the exact English string so missing entries simply fall back to
 * English instead of showing a blank label.
 */
const languageStore = create<{ language: AppLanguage }>(() => ({ language: "en" }));

export function setCurrentLanguage(language: AppLanguage | undefined): void {
  const next: AppLanguage = language === "ru" ? "ru" : "en";
  if (languageStore.getState().language !== next) {
    languageStore.setState({ language: next });
  }
}

export function useLanguage(): AppLanguage {
  return languageStore((state) => state.language);
}

export function getCurrentLanguage(): AppLanguage {
  return languageStore.getState().language;
}

export function translate(
  language: AppLanguage,
  source: string,
  vars?: TranslationVars,
): string {
  const entry = language === "ru" ? RU[source] : undefined;
  let text = typeof entry === "function" ? entry(vars ?? {}) : entry ?? source;
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, (match, key: string) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
    );
  }
  return text;
}

/** Synchronous lookup for render paths; components rerender on settings change. */
export function tr(source: string, vars?: TranslationVars): string {
  return translate(languageStore.getState().language, source, vars);
}

/** Hook form for components that should rerender immediately on language change. */
export function useT(): (source: string, vars?: TranslationVars) => string {
  const language = useLanguage();
  return useCallback(
    (source: string, vars?: TranslationVars) => translate(language, source, vars),
    [language],
  );
}
