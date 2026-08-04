class PlanStore {
  constructor() {
    this._plans = new Map();
    this._seq = 0;
  }

  create({ owner, contentMessage, groups, tag }) {
    const id = `plan_${++this._seq}_${Date.now()}`;
    const plan = {
      id, owner, contentMessage, groups, tag,
      status: 'pending', planMessageId: null, createdAt: Date.now()
    };
    this._plans.set(id, plan);
    return plan;
  }

  get(id) { return this._plans.get(id); }

  getByPlanMessageId(msgId) {
    for (const p of this._plans.values()) {
      if (p.planMessageId === msgId) return p;
    }
    return null;
  }

  setPlanMessageId(id, msgId) {
    const p = this._plans.get(id);
    if (p) p.planMessageId = msgId;
  }

  confirm(id) {
    const p = this._plans.get(id);
    if (p) p.status = 'confirmed';
    return p;
  }

  cancel(id) {
    const p = this._plans.get(id);
    if (p) p.status = 'cancelled';
    return p;
  }

  remove(id) { this._plans.delete(id); }
}

module.exports = { PlanStore };
