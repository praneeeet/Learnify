// Loads the option lists used by filter dropdowns (subjects, concepts, materials, exams).
// Failures degrade to empty lists: filters are optional, the page itself still works.
import { useMemo } from 'react';
import { subjects as subjectsApi, concepts as conceptsApi, materials as materialsApi, exams as examsApi } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';

const byLabel = (a, b) => String(a.label || a.name || '').localeCompare(String(b.label || b.name || ''));

export function useStudyOptions({ withMaterials = true, withExams = false } = {}) {
  const { data, loading, reload } = useAsync(async () => {
    const [s, g, m, e] = await Promise.all([
      subjectsApi.list().catch(() => ({ subjects: [] })),
      conceptsApi.graph().catch(() => ({ nodes: [] })),
      withMaterials ? materialsApi.list({ kind: 'material' }).catch(() => ({ materials: [] })) : { materials: [] },
      withExams ? examsApi.list().catch(() => ({ exams: [] })) : { exams: [] },
    ]);
    return {
      subjects: (s.subjects || []).slice().sort(byLabel),
      concepts: (g.nodes || []).slice().sort(byLabel),
      materials: (m.materials || []).filter(x => x.kind !== 'past_paper').sort(byLabel),
      exams: e.exams || [],
    };
  }, []);

  return useMemo(() => ({
    subjects: data?.subjects || [],
    concepts: data?.concepts || [],
    materials: data?.materials || [],
    exams: data?.exams || [],
    loading,
    reload,
  }), [data, loading, reload]);
}

/** Concepts limited to a subject (all when no subject chosen). */
export const conceptsFor = (concepts, subjectId) =>
  subjectId ? concepts.filter(c => Number(c.subjectId) === Number(subjectId)) : concepts;
