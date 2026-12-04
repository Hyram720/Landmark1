// Aggregates every enabled load source behind one interface, so the driver
// view does not care whether a load was posted here or came from a partner.
import { LocalLoadProvider } from './local.js';
import { PartnerLoadProvider } from './partner.js';

export class LoadBoard {
  constructor(loads, env = process.env) {
    this.providers = [new LocalLoadProvider(loads)];
    if (env.LOADBOARD_PARTNER) {
      this.providers.push(new PartnerLoadProvider({ id: env.LOADBOARD_PARTNER, label: env.LOADBOARD_PARTNER }));
    }
  }

  sources() { return this.providers.map((p) => ({ id: p.id, label: p.label })); }

  async search(filters) {
    const results = [], errors = [];
    await Promise.all(this.providers.map(async (p) => {
      try { results.push(...await p.search(filters)); }
      catch (e) { errors.push({ source: p.id, error: e.message }); }
    }));
    results.sort((a, b) => (a.pickupDate || '').localeCompare(b.pickupDate || '') || b.id - a.id);
    return { results, errors, sources: this.sources() };
  }
}
