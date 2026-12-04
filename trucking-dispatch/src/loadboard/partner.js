// Placeholder for a licensed load-board partner (e.g. a board that offers a
// paid or partner API). Nothing here calls any external service. To plug a
// partner in later:
//   1. Sign a data agreement with the partner (needs owner approval).
//   2. Put its credentials in environment variables (never in files).
//   3. Implement search() to return objects in the same shape as
//      Loads.publicView() with source set to this provider's id.
//   4. Enable it with LOADBOARD_PARTNER=<id>.
export class PartnerLoadProvider {
  constructor({ id, label }) { this.id = id; this.label = label; }
  async search() {
    throw new Error(`Load-board partner "${this.id}" is not configured. No partner integration ships in v1.`);
  }
}
