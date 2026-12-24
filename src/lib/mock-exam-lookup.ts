import {
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import type { MockExamEvent } from '@/types';

export interface ResolvedMockExam {
  exam: MockExamEvent;
  examRef: DocumentReference;
  academyId: string;
}

/**
 * Resolves a mock exam document across academies by eventId.
 * Works for logged-in students (whose personal academyId differs from the admin's academyId)
 * as well as unauthenticated visitors opening a shared mock exam link.
 */
export async function findMockExamById(
  firestore: Firestore,
  eventId: string,
  preferredAcademyId?: string | null
): Promise<ResolvedMockExam | null> {
  if (!eventId) return null;

  // 1. Check cached academyId in sessionStorage first (fast path for /take and /result)
  const cachedAcademyId =
    typeof window !== 'undefined'
      ? sessionStorage.getItem(`mock_exam_${eventId}_academyId`)
      : null;

  const candidateAcademyIds = [cachedAcademyId, preferredAcademyId].filter(
    (id): id is string => Boolean(id)
  );

  for (const academyId of candidateAcademyIds) {
    try {
      const ref = doc(firestore, 'academies', academyId, 'mockExams', eventId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        if (typeof window !== 'undefined') {
          sessionStorage.setItem(`mock_exam_${eventId}_academyId`, academyId);
        }
        return {
          exam: { id: snap.id, ...snap.data() } as MockExamEvent,
          examRef: ref,
          academyId,
        };
      }
    } catch {
      // Continue to collectionGroup lookup
    }
  }

  // 2. Global lookup across all academies' mockExams subcollections
  const snap = await getDocs(collectionGroup(firestore, 'mockExams'));
  const match = snap.docs.find((d) => d.id === eventId);
  if (!match) return null;

  const parentAcademyId = match.ref.parent.parent?.id || (match.data().academyId as string) || '';
  if (typeof window !== 'undefined' && parentAcademyId) {
    sessionStorage.setItem(`mock_exam_${eventId}_academyId`, parentAcademyId);
  }

  return {
    exam: { id: match.id, ...match.data() } as MockExamEvent,
    examRef: match.ref,
    academyId: parentAcademyId,
  };
}
