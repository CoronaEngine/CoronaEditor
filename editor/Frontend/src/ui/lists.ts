/** 列表与选中态的一致性规则：列表里没有的 id 不能继续当选中项。 */

export function pruneSelection<T extends { id: number }>(
  items: T[],
  id: number | null,
): number | null {
  if (id === null) return null
  return items.some((item) => item.id === id) ? id : null
}
