export interface RevisionedSnapshot {
  revision: number;
}

export interface SnapshotTransport<TSnapshot extends RevisionedSnapshot> {
  getSnapshot(): Promise<TSnapshot>;
  onSnapshot(listener: (snapshot: TSnapshot) => void): () => void;
}

export async function connectRevisionedSnapshots<TSnapshot extends RevisionedSnapshot>(
  transport: SnapshotTransport<TSnapshot>,
  listener: (snapshot: TSnapshot) => void,
): Promise<() => void> {
  let ready = false;
  let highestRevision = -1;
  const buffered: TSnapshot[] = [];
  const apply = (snapshot: TSnapshot): void => {
    if (snapshot.revision <= highestRevision) return;
    highestRevision = snapshot.revision;
    listener(snapshot);
  };
  const unsubscribe = transport.onSnapshot((snapshot) => {
    if (!ready) buffered.push(snapshot);
    else apply(snapshot);
  });
  try {
    const initial = await transport.getSnapshot();
    apply(initial);
    buffered.sort((left, right) => left.revision - right.revision);
    for (const snapshot of buffered) apply(snapshot);
    ready = true;
    return unsubscribe;
  } catch (error) {
    unsubscribe();
    throw error;
  }
}
