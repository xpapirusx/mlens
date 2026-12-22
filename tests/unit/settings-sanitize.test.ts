import { describe, expect, it } from "vitest";
import type { AppSettings } from "@shared/types";
import {
  DEFAULT_CLUSTER_COLOR_RULES,
  mergeSettings,
  normalizeSettings,
  sanitizeSettings,
} from "../../src/main/settings/sanitize";

const base = (patch: Partial<AppSettings> = {}): AppSettings =>
  ({
    language: "en",
    theme: "dark",
    colorTheme: "radar",
    customTheme: "",
    accentColor: "",
    kubeconfigPaths: ["/a"],
    customPath: "",
    favorites: [],
    recentClusters: [],
    clusterTabOrder: [],
    catalogSort: "status",
    catalogCountsMode: "active",
    clusterOverviewStyle: "cards",
    clusterColors: {},
    hotbarNames: {},
    hotbarFolders: [],
    clusterColorRules: [...DEFAULT_CLUSTER_COLOR_RULES],
    tableBorders: true,
    mapTab: false,
    filesTab: true,
    guidedCreate: false,
    smoothMouseWheel: false,
    showPerformanceMetrics: false,
    portForwardOpenBrowser: true,
    refreshIntervalSeconds: 60,
    reduceApiLoad: false,
    liveWatch: true,
    kubeGzip: true,
    kubeGzipKinds: {
      discovery: true,
      lists: true,
      details: true,
      metrics: true,
      mutations: true,
    },
    terminalFontSize: 13,
    terminalFontFamily: "DM Mono",
    logFontSize: 12,
    confirmBeforeDelete: true,
    showSystemNamespaces: true,
    recentNamespaces: {},
    lastNamespaces: {},
    detailNamespacePlacement: "top",
    detailSectionPrefs: {},
    overviewSectionPrefs: {},
    overviewSectionCatalog: {},
    detailTabPrefs: {},
    sidebarWidth: 224,
    dockHeight: 340,
    dockFontSize: 13,
    dockLauncherPosition: "left",
    yamlInDock: true,
    logsInDock: true,
    tableRowHeight: 36,
    tableToolbarFontSize: 14,
    tableTextSize: 14,
    tableFilterButtons: false,
    tableMiddleEllipsis: false,
    fontScale: 1,
    uiFontFamily: "DM Sans",
    editorFontFamily: "DM Mono",
    editorFontSize: 12,
    editorLineNumbers: true,
    editorMinimap: false,
    editorTabSize: 2,
    terminalCopyOnSelect: false,
    timeZone: "local",
    collapseCatalogGroups: true,
    colorfulCatalogIcons: false,
    favoriteKinds: [],
    hiddenClusters: [],
    hotbarOrder: [],
    hotbarSlots: [],
    hotbarPages: [[]],
    hotbarPageIndex: 0,
    hotbarWidth: 75,
    hotbarIconSize: 40,
    hotbarSlotsPerPage: 10,
    annotationPresets: {},
    labelPresets: {},
    sidebarGroupOrder: [],
    sidebarExpandedGroups: {},
    sidebarCollapsed: false,
    hiddenCatalogItems: [],
    pinnedCatalogGroups: [],
    catalogMoves: {},
    catalogKindOrder: {},
    tableColumnWidths: {},
    tableColumnOrder: {},
    tableSorts: {},
    detailActionsCollapsed: {},
    ...patch,
  }) as AppSettings;

describe("sanitizeSettings — enums and identifiers", () => {
  it("accepts supported UI languages and drops unknown ones", () => {
    expect(sanitizeSettings({ language: "en" }).language).toBe("en");
    expect(sanitizeSettings({ language: "ru" }).language).toBe("ru");
    expect(sanitizeSettings({ language: "de" as never }).language).toBeUndefined();
  });

  it("accepts supported dock launcher positions and drops unknown ones", () => {
    expect(sanitizeSettings({ dockLauncherPosition: "left" }).dockLauncherPosition).toBe("left");
    expect(sanitizeSettings({ dockLauncherPosition: "tabs-end" }).dockLauncherPosition).toBe("tabs-end");
    expect(sanitizeSettings({ dockLauncherPosition: "right" }).dockLauncherPosition).toBe("right");
    expect(sanitizeSettings({ dockLauncherPosition: "top" as never })).not.toHaveProperty(
      "dockLauncherPosition",
    );
  });

  it("drops unknown theme values but keeps known ones", () => {
    expect(sanitizeSettings({ theme: "dark", colorTheme: "dracula" })).toMatchObject({
      theme: "dark",
      colorTheme: "dracula",
    });
    expect(sanitizeSettings({ theme: "neon" as never })).not.toHaveProperty("theme");
    expect(sanitizeSettings({ colorTheme: "neon" as never })).not.toHaveProperty("colorTheme");
    expect(sanitizeSettings({ catalogSort: "size" as never })).not.toHaveProperty("catalogSort");
  });

  it("keeps an explicit PATH string and drops non-strings", () => {
    expect(sanitizeSettings({ customPath: "/custom/bin" })).toMatchObject({ customPath: "/custom/bin" });
    expect(sanitizeSettings({ customPath: 3 as never })).not.toHaveProperty("customPath");
  });

  it("accepts the shared monospace families in the UI font list", () => {
    expect(
      sanitizeSettings({ uiFontFamily: "Menlo", editorFontFamily: "Monaco", terminalFontFamily: "SFMono-Regular" }),
    ).toMatchObject({ uiFontFamily: "Menlo", editorFontFamily: "Monaco", terminalFontFamily: "SFMono-Regular" });
  });

  it("accepts only the two cluster overview styles", () => {
    expect(sanitizeSettings({ clusterOverviewStyle: "compact" })).toMatchObject({ clusterOverviewStyle: "compact" });
    expect(sanitizeSettings({ clusterOverviewStyle: "charts" as never })).not.toHaveProperty("clusterOverviewStyle");
  });

  it("accepts only the three catalog count modes", () => {
    expect(sanitizeSettings({ catalogCountsMode: "all" })).toMatchObject({ catalogCountsMode: "all" });
    expect(sanitizeSettings({ catalogCountsMode: "none" })).toMatchObject({ catalogCountsMode: "none" });
    expect(sanitizeSettings({ catalogCountsMode: "sometimes" as never })).not.toHaveProperty("catalogCountsMode");
  });

  it("validates user theme names, accents and log font size", () => {
    expect(sanitizeSettings({ customTheme: "nord-test" })).toMatchObject({ customTheme: "nord-test" });
    expect(sanitizeSettings({ customTheme: "../escape" })).toMatchObject({ customTheme: "" });
    expect(sanitizeSettings({ accentColor: "#3b5bdb" })).toMatchObject({ accentColor: "#3b5bdb" });
    expect(sanitizeSettings({ accentColor: "red" })).toMatchObject({ accentColor: "" });
    expect(sanitizeSettings({ logFontSize: 14 })).toMatchObject({ logFontSize: 14 });
    expect(sanitizeSettings({ logFontSize: 99 })).toMatchObject({ logFontSize: 18 });
  });

  it("deduplicates kubeconfig paths, favorites and saved identifiers", () => {
    expect(
      sanitizeSettings({
        kubeconfigPaths: ["/a", "/a", 7 as never, "/b"],
        favorites: ["c1", "c1"] as never,
        hiddenClusters: ["c1", "c1", 3 as never] as never,
        hotbarOrder: ["c2", "c2"] as never,
        clusterTabOrder: ["c3", "c3", 8 as never] as never,
        favoriteKinds: ["v1|Pod", "v1|Pod", 4 as never] as never,
      }),
    ).toMatchObject({
      kubeconfigPaths: ["/a", "/b"],
      favorites: ["c1"],
      hiddenClusters: ["c1"],
      hotbarOrder: ["c2"],
      clusterTabOrder: ["c3"],
      favoriteKinds: ["v1|Pod"],
    });
    expect(sanitizeSettings({ clusterTabOrder: "c1" as never })).not.toHaveProperty("clusterTabOrder");
  });

  it("drops malformed recent clusters and keeps the newest 20", () => {
    const recent = Array.from({ length: 25 }, (_, index) => ({ id: `c${index}`, openedAt: index }));
    const clean = sanitizeSettings({
      recentClusters: [...recent, { id: 1 }, { openedAt: 1 }, null] as never,
    });
    expect(clean.recentClusters).toHaveLength(20);
    expect(clean.recentClusters?.[0]).toEqual({ id: "c0", openedAt: 0 });
  });

  it("keeps at most five unique, non-empty recent namespaces per cluster", () => {
    expect(
      sanitizeSettings({
        recentNamespaces: {
          c1: ["a", "b", "a", "", 3, "c", "d", "e", "f"],
          c2: "bad" as never,
        } as never,
      }),
    ).toEqual({
      recentNamespaces: {
        c1: ["a", "b", "c", "d", "e"],
      },
    });
  });

  it("keeps the last namespace scope per cluster", () => {
    expect(
      sanitizeSettings({
        lastNamespaces: {
          c1: ["a", "a", "", "b"],
          c2: "bad" as never,
        } as never,
      }),
    ).toEqual({
      lastNamespaces: {
        c1: ["a", "b"],
      },
    });
  });

  it("accepts only known per-surface theme overrides", () => {
    expect(sanitizeSettings({ yamlThemeOverride: "dracula" })).toMatchObject({
      yamlThemeOverride: "dracula",
    });
    expect(sanitizeSettings({ terminalThemeOverride: "" })).toMatchObject({
      terminalThemeOverride: "",
    });
    expect(sanitizeSettings({ logThemeOverride: "github-light" })).toMatchObject({
      logThemeOverride: "github-light",
    });
    expect(sanitizeSettings({ yamlThemeOverride: "neon" as never })).not.toHaveProperty(
      "yamlThemeOverride",
    );
  });

  it("keeps only well-formed shortcut overrides", () => {
    expect(
      sanitizeSettings({
        shortcutOverrides: {
          palette: "Mod+Shift+P",
          sidebar: "",
          "bad id": "Mod+X",
          huge: "x".repeat(80),
          number: 3 as never,
        },
      }),
    ).toMatchObject({
      shortcutOverrides: { palette: "Mod+Shift+P", sidebar: "" },
    });
  });

  it("clamps the resizable toolbar widths", () => {
    expect(sanitizeSettings({ tableSearchWidth: 50 })).toMatchObject({ tableSearchWidth: 160 });
    expect(sanitizeSettings({ tableSearchWidth: 900 })).toMatchObject({ tableSearchWidth: 640 });
    expect(sanitizeSettings({ tableNamespaceWidth: 0 })).toMatchObject({ tableNamespaceWidth: 0 });
    expect(sanitizeSettings({ tableNamespaceWidth: 50 })).toMatchObject({ tableNamespaceWidth: 120 });
    expect(sanitizeSettings({ tableNamespaceWidth: 900 })).toMatchObject({ tableNamespaceWidth: 420 });
  });

  it("accepts only supported hotbar and resource catalog positions", () => {
    expect(sanitizeSettings({ hotbarPosition: "bottom" })).toMatchObject({ hotbarPosition: "bottom" });
    expect(sanitizeSettings({ hotbarPosition: "right" })).toMatchObject({ hotbarPosition: "right" });
    expect(sanitizeSettings({ hotbarPosition: "top" as never })).not.toHaveProperty("hotbarPosition");
    expect(sanitizeSettings({ sidebarPosition: "right" })).toMatchObject({ sidebarPosition: "right" });
    expect(sanitizeSettings({ sidebarPosition: "bottom" as never })).not.toHaveProperty("sidebarPosition");
    expect(sanitizeSettings({ clusterTabsPosition: "bottom" })).toMatchObject({
      clusterTabsPosition: "bottom",
    });
    expect(sanitizeSettings({ clusterTabsPosition: "left" as never })).not.toHaveProperty(
      "clusterTabsPosition",
    );
    expect(sanitizeSettings({ hotbarVisible: false })).toMatchObject({ hotbarVisible: false });
    expect(sanitizeSettings({ hotbarVisible: "no" as never })).not.toHaveProperty("hotbarVisible");
    expect(sanitizeSettings({ hotbarHeight: 2 })).toMatchObject({ hotbarHeight: 40 });
    expect(sanitizeSettings({ hotbarHeight: 900 })).toMatchObject({ hotbarHeight: 200 });
  });

  it("accepts only top and bottom namespace placement", () => {
    expect(sanitizeSettings({ detailNamespacePlacement: "bottom" })).toMatchObject({
      detailNamespacePlacement: "bottom",
    });
    expect(sanitizeSettings({ detailNamespacePlacement: "left" as never })).not.toHaveProperty(
      "detailNamespacePlacement",
    );
  });

  it("validates per-kind Details section and tab preferences", () => {
    expect(
      sanitizeSettings({
        detailSectionPrefs: {
          "v1|Pod": {
            order: ["status", "metadata", "status", "nope"],
            hidden: ["labels", "nope"],
            open: { status: "closed", metadata: "sideways" },
          },
          "": { order: ["status"] },
          "v1|Bad": "no" as never,
        } as never,
        detailTabPrefs: {
          "v1|Pod": ["events", "nope", "events"],
          "": ["events"],
          "v1|Bad": "no" as never,
        } as never,
      }),
    ).toEqual({
      detailSectionPrefs: {
        "v1|Pod": { order: ["status", "metadata"], hidden: ["labels"], open: { status: "closed" } },
      },
      detailTabPrefs: {
        "v1|Pod": ["events"],
      },
    });
  });

  it("validates per-kind Overview preferences and the discovered section catalog", () => {
    expect(
      sanitizeSettings({
        overviewSectionPrefs: {
          "v1|Pod": {
            order: ["containers", "status", "containers", 3],
            hidden: ["policy", 7],
            open: { status: "closed", containers: "sideways" },
          },
          "": { order: ["status"] },
          "v1|Bad": "no" as never,
        } as never,
        overviewSectionCatalog: {
          "v1|Pod": [
            { id: "status", label: "Status" },
            { id: "status", label: "Duplicate" },
            { id: "", label: "empty" },
            5,
          ],
          "": [{ id: "status", label: "Status" }],
        } as never,
      }),
    ).toEqual({
      overviewSectionPrefs: {
        "v1|Pod": { order: ["containers", "status"], hidden: ["policy"], open: { status: "closed" } },
      },
      overviewSectionCatalog: {
        "v1|Pod": [{ id: "status", label: "Status" }],
      },
    });
  });
});

describe("sanitizeSettings — colour settings", () => {
  it("keeps only well-formed manual colours", () => {
    expect(
      sanitizeSettings({
        clusterColors: { c1: "#AABBCC", c2: "red", "": "#ffffff", c3: "#12345" } as never,
      }),
    ).toEqual({ clusterColors: { c1: "#AABBCC" } });
  });

  it("validates and caps colour rules", () => {
    const rules = Array.from({ length: 105 }, (_, index) => ({
      pattern: `p${index}`,
      color: "#15803d",
    }));
    const clean = sanitizeSettings({
      clusterColorRules: [
        ...rules,
        { pattern: "", color: "#15803d" },
        { pattern: "x".repeat(201), color: "#15803d" },
        { pattern: "ok", color: "green" },
      ] as never,
    });
    expect(clean.clusterColorRules).toHaveLength(100);
    expect(clean.clusterColorRules?.[0]).toEqual({ pattern: "p0", color: "#15803d" });
  });
});

describe("sanitizeSettings — numbers", () => {
  it("clamps intervals and sizes", () => {
    expect(
      sanitizeSettings({
        refreshIntervalSeconds: 999,
        terminalFontSize: 2,
        sidebarWidth: 100,
        dockHeight: 5000,
        dockFontSize: 99,
        tableToolbarFontSize: 1,
        tableTextSize: 99,
        hotbarWidth: 5,
        hotbarIconSize: 100,
        hotbarSlotsPerPage: 50,
        fontScale: 9,
        editorFontSize: 100,
        editorTabSize: 0,
      }),
    ).toMatchObject({
      refreshIntervalSeconds: 300,
      terminalFontSize: 9,
      sidebarWidth: 170,
      dockHeight: 900,
      dockFontSize: 16,
      tableToolbarFontSize: 10,
      tableTextSize: 22,
      hotbarWidth: 30,
      hotbarIconSize: 64,
      hotbarSlotsPerPage: 20,
      fontScale: 2,
      editorFontSize: 24,
      editorTabSize: 1,
    });
  });

  it("rounds fractions and rejects a non-whitelisted row height", () => {
    expect(sanitizeSettings({ refreshIntervalSeconds: 12.6, tableRowHeight: 37, fontScale: 1.234 })).toMatchObject({
      refreshIntervalSeconds: 13,
      tableRowHeight: 36,
      fontScale: 1.23,
    });
  });

  it("keeps a supported table row height", () => {
    expect(sanitizeSettings({ tableRowHeight: 44 })).toMatchObject({ tableRowHeight: 44 });
  });

  it("keeps only short string cluster versions", () => {
    expect(
      sanitizeSettings({
        clusterVersions: { a: "1.30", b: 42, c: "", d: "x".repeat(70) },
      } as never),
    ).toMatchObject({ clusterVersions: { a: "1.30" } });
    expect(sanitizeSettings({ clusterVersions: "bad" } as never)).not.toHaveProperty("clusterVersions");
  });

  it("accepts accessibility booleans and drops non-booleans", () => {
    expect(
      sanitizeSettings({
        reduceMotion: true,
        largeTargets: true,
        underlineLinks: true,
        highContrast: true,
      }),
    ).toMatchObject({ reduceMotion: true, largeTargets: true, underlineLinks: true, highContrast: true });
    expect(
      sanitizeSettings({
        reduceMotion: "yes",
        largeTargets: 1,
        underlineLinks: null,
        highContrast: "high",
      } as never),
    ).not.toHaveProperty("reduceMotion");
  });
});

describe("sanitizeSettings — fonts and booleans", () => {
  it("validates font families and terminal themes", () => {
    expect(
      sanitizeSettings({
        uiFontFamily: "Ubuntu",
        editorFontFamily: "JetBrains Mono",
        terminalFontFamily: "Fira Code",
        timeZone: "utc",
      }),
    ).toMatchObject({
      uiFontFamily: "Ubuntu",
      editorFontFamily: "JetBrains Mono",
      terminalFontFamily: "Fira Code",
      timeZone: "utc",
    });
    expect(
      sanitizeSettings({
        uiFontFamily: "Comic Sans",
        editorFontFamily: "Comic Sans",
        terminalFontFamily: "Comic Sans",
        timeZone: "mars" as never,
      }),
    ).toEqual({});
  });

  it("drops boolean settings with a non-boolean value", () => {
    expect(
      sanitizeSettings({
        portForwardOpenBrowser: "yes" as never,
        tableBorders: 1 as never,
        smoothMouseWheel: null as never,
        sidebarCollapsed: "no" as never,
        liveWatch: "on" as never,
        reduceApiLoad: 0 as never,
        yamlInDock: "on" as never,
        logsInDock: 1 as never,
        tableFilterButtons: "yes" as never,
        tableMiddleEllipsis: "yes" as never,
        editorLineNumbers: "yes" as never,
        terminalCopyOnSelect: 1 as never,
      }),
    ).toEqual({});
  });
});

describe("sanitizeSettings — hotbar", () => {
  it("slices the legacy slot list to the page capacity and blanks non-strings", () => {
    expect(
      sanitizeSettings({ hotbarSlotsPerPage: 4, hotbarSlots: ["a", "b", "c", "d", "e", 3] as never }),
    ).toMatchObject({ hotbarSlots: ["a", "b", "c", "d"] });
    expect(sanitizeSettings({ hotbarSlotsPerPage: 4, hotbarSlots: ["a", 3] as never })).toMatchObject({
      hotbarSlots: ["a", null],
    });
  });

  it("slices every page and caps the number of pages", () => {
    const pages = Array.from({ length: 15 }, (_, index) =>
      Array.from({ length: 12 }, (_value, slot) => `c${index}-${slot}`),
    );
    const clean = sanitizeSettings({ hotbarSlotsPerPage: 10, hotbarPages: pages as never });
    expect(clean.hotbarPages).toHaveLength(12);
    expect(clean.hotbarPages?.[0]).toHaveLength(10);
    expect(clean.hotbarPages?.[0]?.[9]).toBe("c0-9");
  });

  it("always leaves at least one page and clamps the page index", () => {
    expect(sanitizeSettings({ hotbarPages: [] as never })).toMatchObject({ hotbarPages: [[]] });
    expect(sanitizeSettings({ hotbarPageIndex: -3 })).toMatchObject({ hotbarPageIndex: 0 });
    expect(sanitizeSettings({ hotbarPageIndex: 2.7 })).toMatchObject({ hotbarPageIndex: 3 });
    expect(sanitizeSettings({ hotbarPageIndex: Number.NaN })).not.toHaveProperty("hotbarPageIndex");
    expect(sanitizeSettings({ hotbarPageIndex: Number.POSITIVE_INFINITY })).not.toHaveProperty(
      "hotbarPageIndex",
    );
  });

  it("keeps trimmed custom tile names and drops blanks", () => {
    expect(
      sanitizeSettings({
        hotbarNames: { c1: " Prod ", c2: "   ", c3: 5 as never } as never,
      }),
    ).toMatchObject({ hotbarNames: { c1: "Prod" } });
  });

  it("only keeps a boolean guided-create preference", () => {
    expect(sanitizeSettings({ guidedCreate: true })).toMatchObject({ guidedCreate: true });
    expect(sanitizeSettings({ guidedCreate: "yes" as never })).not.toHaveProperty("guidedCreate");
  });

  it("keeps boolean Map and Files tab toggles", () => {
    expect(sanitizeSettings({ mapTab: true, filesTab: false })).toMatchObject({
      mapTab: true,
      filesTab: false,
    });
    expect(sanitizeSettings({ mapTab: 1 as never, filesTab: "no" as never })).not.toMatchObject({
      mapTab: expect.anything(),
      filesTab: expect.anything(),
    });
  });

  it("accepts only the two layout styles", () => {
    expect(sanitizeSettings({ layoutStyle: "classic" })).toMatchObject({ layoutStyle: "classic" });
    expect(sanitizeSettings({ layoutStyle: "modern" })).toMatchObject({ layoutStyle: "modern" });
    expect(sanitizeSettings({ layoutStyle: "classic-down" })).toMatchObject({
      layoutStyle: "classic-down",
    });
    expect(sanitizeSettings({ layoutStyle: "neon" as never })).not.toHaveProperty("layoutStyle");
  });

  it("normalises custom columns, dedupes them and drops invalid entries", () => {
    const clean = sanitizeSettings({
      customColumns: [
        {
          id: "c1",
          apiVersion: " pinata.cloud.mts.ru/v1alpha1 ",
          kind: " LibvirtHypervisor ",
          source: "annotation",
          key: " minihub.mms.ru/tags ",
          name: " Tags ",
        },
        {
          id: "c2",
          apiVersion: "pinata.cloud.mts.ru/v1alpha1",
          kind: "LibvirtHypervisor",
          source: "annotation",
          key: "minihub.mms.ru/tags",
        },
        { id: "c3", apiVersion: "v1", kind: "Pod", source: "other" as never, key: "app" },
        { id: "", apiVersion: "v1", kind: "Pod", source: "label", key: "app" },
      ] as never,
    });
    expect(clean.customColumns).toEqual([
      {
        id: "c1",
        apiVersion: "pinata.cloud.mts.ru/v1alpha1",
        kind: "LibvirtHypervisor",
        source: "annotation",
        key: "minihub.mms.ru/tags",
        name: "Tags",
      },
    ]);
  });

  it("keeps folder slots when the patch does not touch the folder list", () => {
    // Page reorders and auto-placement write only hotbarPages/hotbarSlots.
    // They must not be read as "there are no folders" and blank the slots.
    expect(
      sanitizeSettings({
        hotbarPages: [["folder:f1", "c1", null]] as never,
        hotbarSlots: ["folder:f1", "c1", null] as never,
      }),
    ).toMatchObject({
      hotbarPages: [["folder:f1", "c1", null]],
      hotbarSlots: ["folder:f1", "c1", null],
    });
    // Merging a pages-only update leaves an existing folder and its slot intact.
    const withFolder = base({
      hotbarFolders: [{ id: "f1", name: "Prod", clusters: ["c1"] }],
      hotbarPages: [["folder:f1", null]],
      hotbarSlots: ["folder:f1", null],
    });
    const merged = mergeSettings(withFolder, { hotbarPages: [["folder:f1", "c2"]] });
    expect(merged.hotbarFolders).toEqual([{ id: "f1", name: "Prod", clusters: ["c1"] }]);
    expect(merged.hotbarPages).toEqual([["folder:f1", "c2"]]);
  });

  it("keeps valid folders and blanks slots that point at a missing folder", () => {
    const clean = sanitizeSettings({
      hotbarFolders: [{ id: "f1", name: " Pair ", clusters: ["c1", "c1", "", 3] }] as never,
      hotbarPages: [["folder:f1", "folder:missing", "c1"]] as never,
    });
    expect(clean.hotbarFolders).toEqual([{ id: "f1", name: "Pair", clusters: ["c1"] }]);
    expect(clean.hotbarPages?.[0]).toEqual(["folder:f1", null, "c1"]);
  });
});

describe("sanitizeSettings — maps and presets", () => {
  it("keeps only string preset entries with a non-empty key", () => {
    expect(
      sanitizeSettings({
        labelPresets: { app: "web", "": "x", count: 3 as never } as never,
        annotationPresets: { note: "keep", other: null as never } as never,
      }),
    ).toEqual({
      labelPresets: { app: "web" },
      annotationPresets: { note: "keep" },
    });
  });

  it("validates catalog maps and order lists", () => {
    expect(
      sanitizeSettings({
        hiddenCatalogItems: ["a", "a", 1 as never] as never,
        pinnedCatalogGroups: ["g", "g"] as never,
        catalogMoves: { "kind:v1|Pod": "workloads", empty: "" } as never,
        catalogKindOrder: { g: ["a", "a", 2 as never] } as never,
        sidebarGroupOrder: ["x", 2 as never] as never,
        sidebarExpandedGroups: { g: true, h: "yes" } as never,
        detailActionsCollapsed: { "v1|Pod": true, "v1|Node": "yes" } as never,
      }),
    ).toMatchObject({
      hiddenCatalogItems: ["a"],
      pinnedCatalogGroups: ["g"],
      catalogMoves: { "kind:v1|Pod": "workloads" },
      catalogKindOrder: { g: ["a"] },
      sidebarGroupOrder: ["x"],
      sidebarExpandedGroups: { g: true },
      detailActionsCollapsed: { "v1|Pod": true },
    });
  });

  it("clamps column widths and keeps only valid sort/order entries", () => {
    const clean = sanitizeSettings({
      tableColumnWidths: { a: 40, b: 5000, c: "wide" as never, d: Number.NaN } as never,
      tableColumnOrder: { a: ["x", "y"], b: "bad" } as never,
      tableSorts: {
        a: { key: "age", direction: "desc" },
        b: { key: "", direction: "asc" },
        c: { key: "name", direction: "up" },
        d: null,
      } as never,
    });
    expect(clean.tableColumnWidths).toEqual({ a: 60, b: 1200 });
    expect(clean.tableColumnOrder).toEqual({ a: ["x", "y"] });
    expect(clean.tableSorts).toEqual({ a: { key: "age", direction: "desc" } });
  });
});

describe("sanitizeSettings — network, sync and Helm", () => {
  it("validates the proxy mode and trims its fields", () => {
    expect(
      sanitizeSettings({
        proxyMode: "manual",
        proxyUrl: "  http://proxy:3128  ",
        proxyUsername: " user ",
        proxyPassword: " secret ",
        allowUntrustedCAs: true,
      }),
    ).toMatchObject({
      proxyMode: "manual",
      proxyUrl: "http://proxy:3128",
      proxyUsername: "user",
      proxyPassword: " secret ",
      allowUntrustedCAs: true,
    });
    expect(sanitizeSettings({ proxyMode: "bogus" as never })).not.toHaveProperty("proxyMode");
    expect(sanitizeSettings({ allowUntrustedCAs: "yes" as never })).not.toHaveProperty("allowUntrustedCAs");
  });

  it("keeps only valid per-cluster proxy entries", () => {
    const clean = sanitizeSettings({
      clusterProxies: {
        c1: { mode: "none", allowUntrustedCAs: true, url: "", username: 4 },
        c2: { mode: "bogus", url: " proxy:8080 " },
        "": { mode: "manual" },
      } as never,
    });
    expect(clean.clusterProxies).toEqual({
      c1: { mode: "none", allowUntrustedCAs: true },
      c2: { url: "proxy:8080" },
    });
  });

  it("deduplicates sync paths and validates the Helm settings", () => {
    expect(
      sanitizeSettings({
        kubeconfigSyncPaths: [" /a ", "/a", "/b", 3 as never],
        kubeconfigSyncManaged: ["/a", "/a", 5 as never] as never,
        helmPath: "  /usr/local/bin/helm  ",
        helmServerSide: true,
        hotbarShowEmptySlots: true,
      }),
    ).toMatchObject({
      kubeconfigSyncPaths: ["/a", "/b"],
      kubeconfigSyncManaged: ["/a"],
      helmPath: "/usr/local/bin/helm",
      helmServerSide: true,
      hotbarShowEmptySlots: true,
    });
    expect(sanitizeSettings({ helmServerSide: "yes" as never })).not.toHaveProperty("helmServerSide");
    expect(sanitizeSettings({ hotbarShowEmptySlots: "yes" as never })).not.toHaveProperty(
      "hotbarShowEmptySlots",
    );
  });
});

describe("normalizeSettings", () => {
  it("seeds the starter colour rule only when the list is empty", () => {
    expect(normalizeSettings(base({ clusterColorRules: [] })).clusterColorRules).toEqual(
      DEFAULT_CLUSTER_COLOR_RULES,
    );
    const existing = [{ pattern: "prod", color: "#b91c1c" }];
    expect(normalizeSettings(base({ clusterColorRules: existing })).clusterColorRules).toBe(existing);
  });

  it("migrates the legacy hotbarSlots array into page one", () => {
    const settings = base({
      hotbarPages: [[]],
      hotbarSlots: ["a", "b", "c", "d", "e"],
      hotbarSlotsPerPage: 4,
    });
    expect(normalizeSettings(settings).hotbarPages).toEqual([["a", "b", "c", "d"]]);
  });

  it("does not overwrite an already populated page", () => {
    const pages = [["x"], ["y"]];
    const settings = base({ hotbarPages: pages, hotbarSlots: ["legacy"] });
    expect(normalizeSettings(settings).hotbarPages).toBe(pages);
  });

  it("keeps one page and a valid index", () => {
    const settings = base({ hotbarPages: [], hotbarPageIndex: 5 });
    expect(normalizeSettings(settings).hotbarPages).toEqual([[]]);
    expect(normalizeSettings(settings).hotbarPageIndex).toBe(0);

    const pages = [["a"], ["b"], ["c"]];
    expect(normalizeSettings(base({ hotbarPages: pages, hotbarPageIndex: 9 })).hotbarPageIndex).toBe(2);
    expect(normalizeSettings(base({ hotbarPages: pages, hotbarPageIndex: -1 })).hotbarPageIndex).toBe(0);
    expect(normalizeSettings(base({ hotbarPages: pages, hotbarPageIndex: 1 })).hotbarPageIndex).toBe(1);
  });
});

describe("mergeSettings", () => {
  it("sanitises the patch and leaves rejected values out", () => {
    const state = base({ theme: "dark" });
    const next = mergeSettings(state, { theme: "neon" as never, fontScale: 9 });
    expect(next.theme).toBe("dark");
    expect(next.fontScale).toBe(2);
  });

  it("clamps the page index to the new page list and mirrors the active page", () => {
    const state = base({ hotbarPages: [["a"], ["b"]], hotbarPageIndex: 1, hotbarSlots: ["old"] });
    const next = mergeSettings(state, { hotbarPages: [["x"], ["y"]] });
    expect(next.hotbarPageIndex).toBe(1);
    expect(next.hotbarSlots).toEqual(["y"]);

    const clamped = mergeSettings(state, { hotbarPages: [["only"]] });
    expect(clamped.hotbarPageIndex).toBe(0);
    expect(clamped.hotbarSlots).toEqual(["only"]);
  });

  it("keeps the legacy hotbarSlots mirror in sync even for unrelated patches", () => {
    const state = base({ hotbarPages: [["a"], ["b"]], hotbarPageIndex: 1, hotbarSlots: ["stale"] });
    expect(mergeSettings(state, { fontScale: 1.1 }).hotbarSlots).toEqual(["b"]);
  });

  it("merges partial kubeGzipKinds patches and fills missing kinds", () => {
    const state = base();
    const next = mergeSettings(state, {
      kubeGzipKinds: { lists: false },
    } as unknown as Partial<AppSettings>);
    expect(next.kubeGzipKinds).toEqual({
      discovery: true,
      lists: false,
      details: true,
      metrics: true,
      mutations: true,
    });
    expect(
      normalizeSettings(
        base({ kubeGzipKinds: { lists: false } as unknown as AppSettings["kubeGzipKinds"] }),
      ).kubeGzipKinds,
    ).toEqual({
      discovery: true,
      lists: false,
      details: true,
      metrics: true,
      mutations: true,
    });
  });
});
