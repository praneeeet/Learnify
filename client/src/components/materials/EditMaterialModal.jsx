// Rename a material and/or move it to another subject.
import React, { useEffect, useState } from 'react';
import { materials as materialsApi } from '../../services/api';
import { useToast } from '../Toast';
import { Button, Field, Input, Modal, Select } from '../ui';

export default function EditMaterialModal({ material, subjects, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (material) { setName(material.name || ''); setSubjectId(material.subjectId ? String(material.subjectId) : ''); setError(''); }
  }, [material]);

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) { setError('Name cannot be empty'); return; }
    setSaving(true);
    try {
      const { material: updated } = await materialsApi.update(material.id, {
        name: name.trim(), subjectId: subjectId ? Number(subjectId) : null,
      });
      toast.success('Material updated');
      onSaved?.(updated);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={Boolean(material)} onClose={onClose} title="Rename or move"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="edit-material-form" loading={saving}>Save</Button>
      </>}>
      <form id="edit-material-form" onSubmit={submit} className="space-y-3">
        <Field label="Name" error={error}>
          <Input value={name} onChange={e => { setName(e.target.value); setError(''); }} maxLength={255} required />
        </Field>
        <Field label="Subject">
          <Select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
            <option value="">No subject</option>
            {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}
