const PLATFORM_ALIASES = [
  ["twitter", "推特", "x"],
  ["telegram", "电报", "tg"],
  ["discord", "迪斯科"],
  ["instagram", "ins", "照片墙"],
  ["facebook", "脸书", "fb"],
  ["tiktok", "抖音国际版"],
  ["gmail", "谷歌邮箱"],
  ["outlook", "hotmail", "微软邮箱"],
  ["chatgpt", "gpt", "openai"],
  ["claude", "克劳德"],
  ["gemini", "双子座"],
  ["youtube", "油管"],
  ["github", "github copilot"],
] as const

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().trim()
}

function contains(text: string, term: string) {
  if (/^[a-z0-9]+$/.test(term)) {
    return text.split(/[^a-z0-9]+/).includes(term)
  }
  return text.includes(term)
}

export function matchesCatalogSearch(text: string, query: string) {
  const normalized = normalize(text)
  return normalize(query).split(/\s+/).filter(Boolean).every(term => {
    const aliases = PLATFORM_ALIASES.find(group => group.some(alias => alias === term))
    return aliases
      ? aliases.some(alias => contains(normalized, alias))
      : normalized.includes(term)
  })
}
