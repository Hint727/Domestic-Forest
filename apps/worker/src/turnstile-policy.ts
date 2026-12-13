export const turnstileScenes = {
  login: "turnstile_login_enabled",
  register: "turnstile_register_enabled",
  order: "turnstile_order_enabled",
  query: "turnstile_query_enabled",
  deliver: "turnstile_deliver_enabled",
  refresh: "turnstile_refresh_enabled",
  txid: "turnstile_txid_enabled",
} as const;
export const turnstileSceneDefaults = Object.fromEntries(Object.values(turnstileScenes).map(key => [key,true]));
export function turnstileSceneForRule(rule: string): keyof typeof turnstileScenes | null {
  const scenes: Record<string,keyof typeof turnstileScenes> = {login:"login",register:"register",order:"order","order-query":"query","order-deliver":"deliver"};
  return scenes[rule] || null;
}
export function turnstileSceneEnabled(config: Record<string,string>, scene: keyof typeof turnstileScenes) { return scene !== "refresh" && scene !== "txid" && config[turnstileScenes[scene]] !== "false"; }
export function publicTurnstileScenes(config: Record<string,string>) { return Object.fromEntries(Object.keys(turnstileScenes).map(scene=>[scene,turnstileSceneEnabled(config,scene as keyof typeof turnstileScenes)])); }
