/**
 * The cloud an operator runs at ("Verda"), for display. The backend names an
 * operator "<provider> · <cloud>" ("Cere · Verda"); the provider is shown
 * elsewhere, so only the cloud is.
 */
export const cloudName = (name: string): string => {
  const i = name.lastIndexOf(' · ');
  const cloud = i >= 0 ? name.slice(i + 3).trim() : name.trim();
  return cloud || name;
};
