export interface TurnstileChallenge { id: string; siteKey?: string; resolve: (token: string | null) => void; accept?: () => void }

// Keep each proof attached to its original request, including immediate follow-up
// operations (query -> delivery) and concurrent manual operations.
export class TurnstileChallenges {
  private current: TurnstileChallenge | null = null
  private waiting: TurnstileChallenge[] = []
  constructor(private changed: (id: string | null) => void) {}
  get active() { return this.current }
  get activeId() { return this.current?.id || null }
  enqueue(challenge: TurnstileChallenge) {
    challenge.accept?.()
    this.waiting.push(challenge)
    if (!this.current) this.advance()
  }
  private advance() { this.current = this.waiting.shift() || null; this.changed(this.activeId) }
  complete(id: string, token: string | null) {
    if (this.current?.id !== id) return false
    const request = this.current; this.current = null
    request.resolve(token); this.advance(); return true
  }
  cancel(id: string) {
    if (this.activeId === id) { this.complete(id, null); return }
    const index = this.waiting.findIndex(item => item.id === id)
    if (index >= 0) this.waiting.splice(index, 1)[0].resolve(null)
  }
  clear() {
    const requests = [...(this.current ? [this.current] : []), ...this.waiting]
    this.current = null; this.waiting = []
    requests.forEach(request => request.resolve(null))
  }
}
