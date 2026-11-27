// Modal to add a web article or YouTube video as a material.
import React, { useEffect, useState } from 'react';
import { Globe, Youtube } from 'lucide-react';
import { materials as materialsApi } from '../../services/api';
import { useToast } from '../Toast';
import { Button, Field, Input, Modal, Select } from '../ui';
import { isYouTubeUrl } from './materialMeta';

export default function AddLinkModal({ open, onClose, subjects, defaultSubjectId = '', onAdded }) {
  const toast = useToast();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(defaultSubjectId);
  const [kind, setKind] = useState('material');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) { setUrl(''); setTitle(''); setError(''); setSubjectId(defaultSubjectId); setKind('material'); }
  }, [open, defaultSubjectId]);

  const trimmed = url.trim();
  const video = isYouTubeUrl(trimmed);

  async function submit(e) {
    e.preventDefault();
    let parsed;
    try { parsed = new URL(trimmed); } catch { parsed = null; }
    if (!parsed || !/^https?:$/.test(parsed.protocol)) { setError('Enter a full web address starting with http:// or https://'); return; }
    setSaving(true);
    setError('');
    try {
      const { material } = await materialsApi.addLink({
        url: trimmed, title: title.trim() || undefined, subjectId: subjectId ? Number(subjectId) : undefined, kind,
      });
      toast.success(video ? 'Video added — Learnify is reading the transcript.' : 'Link added — Learnify is reading the page.');
      onAdded?.(material);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add a web article or video"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="add-link-form" loading={saving} icon={video ? Youtube : Globe}>Add {video ? 'video' : 'link'}</Button>
      </>}>
      <form id="add-link-form" onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Web address" error={error}
          hint={trimmed && video ? 'YouTube video detected — Learnify will use its transcript.' : 'Articles, documentation pages, Wikipedia or a YouTube video.'}>
          <Input type="url" inputMode="url" required autoComplete="off" placeholder="https://…" value={url}
            onChange={e => { setUrl(e.target.value); setError(''); }} />
        </Field>
        <Field label="Title (optional)">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Defaults to the page title" maxLength={255} />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Subject">
            <Select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
              <option value="">No subject</option>
              {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Add as">
            <Select value={kind} onChange={e => setKind(e.target.value)}>
              <option value="material">Study material</option>
              <option value="syllabus">Syllabus</option>
            </Select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}
