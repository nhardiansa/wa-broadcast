class PlanStore {
  constructor() {
    this._plans = new Map();
    this._seq = 0;
  }

  create({ owner, contentMessage, groups, tag, type, recipients, revision, chatJid }) {
    const id = `plan_${++this._seq}_${Date.now()}`;
    const planType = type || 'group';
    const plan = {
      id, owner, contentMessage,
      type: planType,
      groups,
      recipients: recipients || null,
      tag: planType === 'contact' ? (tag === undefined ? null : tag) : tag,
      revision: revision === undefined ? null : revision,
      chatJid: chatJid === undefined ? null : chatJid,
      status: planType === 'contact' ? 'draft' : 'pending',
      previewMessageIds: [],
      cancelReason: null,
      planMessageId: null,
      createdAt: Date.now()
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

  findByPreviewMessageId(msgId) {
    for (const p of this._plans.values()) {
      if (Array.isArray(p.previewMessageIds) && p.previewMessageIds.includes(msgId)) return p;
    }
    return null;
  }

  setPlanMessageId(id, msgId) {
    const p = this._plans.get(id);
    if (p) p.planMessageId = msgId;
  }

  markPending(id) {
    const p = this._plans.get(id);
    if (p && p.status === 'draft') p.status = 'pending';
    return p;
  }

  confirm(id) {
    const p = this._plans.get(id);
    if (p) p.status = 'confirmed';
    return p;
  }

  cancel(id, reason = null) {
    const p = this._plans.get(id);
    if (p) {
      p.status = 'cancelled';
      if (reason) p.cancelReason = reason;
    }
    return p;
  }

  invalidateByType(type, reason) {
    const affected = [];
    for (const p of this._plans.values()) {
      if (p.type !== type) continue;
      if (p.status !== 'pending') continue;
      p.status = 'cancelled';
      p.cancelReason = reason || null;
      affected.push(p);
    }
    return affected;
  }

  remove(id) { this._plans.delete(id); }
}

module.exports = { PlanStore };
