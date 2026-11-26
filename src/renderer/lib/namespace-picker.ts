/**
 * Ordering and filtering for the namespace scope picker. Kept pure so the
 * sections (chosen / recent / rest) and the system-namespace switch can be
 * tested without rendering the menu.
 */

export interface NamespacePickerSections {
  /** Every namespace matching the system/search filters, alphabetically. */
  visible: string[];
  /** Selected namespaces, alphabetically, pinned under "All namespaces". */
  chosen: string[];
  /** Recently chosen namespaces that are not currently selected, newest first. */
  recent: string[];
  /** Everything else, alphabetically. */
  rest: string[];
}

export function namespacePickerSections({
  namespaces,
  selected,
  recent,
  search,
  showSystemNamespaces,
}: {
  namespaces: string[];
  selected: string[];
  recent: string[];
  search: string;
  showSystemNamespaces: boolean;
}): NamespacePickerSections {
  const chosenSet = new Set(selected);
  const term = search.trim().toLowerCase();
  const visible = namespaces
    .filter((namespace) => showSystemNamespaces || !namespace.startsWith("kube-"))
    .filter((namespace) => !term || namespace.toLowerCase().includes(term))
    .sort((left, right) => left.localeCompare(right));

  const recentVisible = recent
    .filter((namespace) => namespaces.includes(namespace))
    .filter((namespace) => showSystemNamespaces || !namespace.startsWith("kube-"))
    .filter((namespace) => !term || namespace.toLowerCase().includes(term))
    .filter((namespace) => !chosenSet.has(namespace));

  return {
    visible,
    chosen: visible.filter((namespace) => chosenSet.has(namespace)),
    recent: recentVisible,
    rest: visible.filter(
      (namespace) => !chosenSet.has(namespace) && !recentVisible.includes(namespace),
    ),
  };
}

export function namespaceScopeLabel(value: string[]): string {
  if (value.length === 0) return "All namespaces";
  if (value.length === 1) return value[0];
  return `${value.length} namespaces`;
}
