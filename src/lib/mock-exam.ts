import { collectionGroup, doc, getDoc, getDocs, type DocumentReference, type Firestore } from 'firebase/firestore';

export async function resolveMockExamRef(
  db: Firestore,
  eventId: string,
  academyId?: string | null
): Promise<DocumentReference | null> {
  if (academyId) {
    const ref = doc(db, 'academies', academyId, 'mockExams', eventId);
    const snap = await getDoc(ref);
    if (snap.exists()) return ref;
  }
  // Legacy links have no academy id, so look the exam up across all academies.
  const all = await getDocs(collectionGroup(db, 'mockExams'));
  const match = all.docs.find((d) => d.id === eventId);
  return match ? match.ref : null;
}

export function mockExamPath(eventId: string, academyId?: string | null, suffix = ''): string {
  return `/mock-exam/${eventId}${suffix}${academyId ? `?a=${encodeURIComponent(academyId)}` : ''}`;
}

export function mockExamShareUrl(eventId: string, academyId?: string | null): string {
  return `https://pinnacleacademia.com${mockExamPath(eventId, academyId)}`;
}
