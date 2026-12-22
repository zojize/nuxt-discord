type Outcome = 'ok' | 'error' | 'denied' | 'timeout' | 'cancelled'

export class InteractionHealth {
  #totals = {
    active: 0,
    succeeded: 0,
    failed: 0,
    denied: 0,
    timedOut: 0,
    lastSuccessAt: null as number | null,
    lastFailureAt: null as number | null,
  }

  snapshot() {
    return { ...this.#totals }
  }

  start() {
    const totals = this.#totals
    totals.active++
    // A successful reactive reply can outlive its dispatch by many minutes.
    let finished = false
    return (outcome: Outcome) => {
      if (finished)
        return
      finished = true
      totals.active--
      if (outcome === 'ok') {
        totals.succeeded++
        totals.lastSuccessAt = Date.now()
      }
      else if (outcome === 'denied') {
        totals.denied++
      }
      else if (outcome === 'error' || outcome === 'timeout') {
        totals[outcome === 'error' ? 'failed' : 'timedOut']++
        totals.lastFailureAt = Date.now()
      }
    }
  }
}
