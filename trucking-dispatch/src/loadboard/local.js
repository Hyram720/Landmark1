// Load-board provider backed by loads posted directly in this app (app.db).
export class LocalLoadProvider {
  id = 'direct';
  label = 'Posted on Sun Dispatch';
  constructor(loads) { this.loads = loads; }
  async search(filters) { return this.loads.search(filters); }
}
