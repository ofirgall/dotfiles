// Single-poller lease stored in the ofir.pull-requests doc. Pure.

// Whether `me` may poll: nobody holds the lease, I hold it, or it expired.
export function shouldPoll(doc, me, now) {
  const lease = doc && doc.lease;
  if (!lease || !lease.owner) return true;
  if (lease.owner === me) return true;
  return !(Number.isFinite(lease.expires) && lease.expires > now);
}

export function nextLease(me, now, ttl) {
  return { owner: me, expires: now + ttl };
}
