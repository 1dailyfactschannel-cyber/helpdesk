import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, CircleAlert, FileText, LoaderCircle, Plus, Send, X } from 'lucide-react';
import type { PublicForm } from '../types';
import { ATTACHMENT_MAX_BYTES, FORM_FIELD_LIMITS } from '../types';
import { uploadTicketFile } from '../lib/attachments';
import { formatFileSize } from '../lib/utils';

type PageState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; form: PublicForm }
  | { phase: 'submitting'; form: PublicForm }
  | { phase: 'done'; ticketId: number; filesNote?: string };

async function fetchPublicForm(slug: string): Promise<PublicForm> {
  const response = await fetch(`/api/forms/${encodeURIComponent(slug)}/public`);
  const payload = await response.json().catch(() => null) as { form?: PublicForm; error?: string } | null;
  if (!response.ok || !payload?.form) throw new Error(payload?.error ?? `Форма недоступна (HTTP ${response.status})`);
  return payload.form;
}

export function PublicFormPage({ slug }: { slug: string }) {
  const [state, setState] = useState<PageState>({ phase: 'loading' });
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [honeypot, setHoneypot] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ phase: 'loading' });
    fetchPublicForm(slug)
      .then((form) => { if (!cancelled) setState({ phase: 'ready', form }); })
      .catch((error: unknown) => {
        if (!cancelled) setState({ phase: 'error', message: error instanceof Error ? error.message : 'Форма недоступна' });
      });
    return () => { cancelled = true; };
  }, [slug]);

  const form = state.phase === 'ready' || state.phase === 'submitting' ? state.form : null;

  const addFiles = (incoming: File[]) => {
    setSubmitError('');
    const accepted: string[] = [];
    const rejected: string[] = [];
    for (const file of incoming) {
      if (file.size > ATTACHMENT_MAX_BYTES) rejected.push(`${file.name} больше 100 МБ`);
      else accepted.push(file.name);
    }
    setFiles((current) => {
      const merged = [...current, ...incoming.filter((file) => accepted.includes(file.name) && !current.some((item) => item.name === file.name && item.size === file.size))];
      return merged.slice(0, FORM_FIELD_LIMITS.maxFiles);
    });
    if (rejected.length > 0) setSubmitError(rejected.join('. '));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || state.phase !== 'ready') return;
    setFieldErrors({});
    setSubmitError('');
    setState({ phase: 'submitting', form });
    try {
      const response = await fetch(`/api/forms/${encodeURIComponent(slug)}/submissions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values, company: honeypot }),
      });
      const payload = await response.json().catch(() => null) as {
        ticketId?: number; error?: string; fieldErrors?: Record<string, string>;
      } | null;
      if (response.status === 400 && payload?.fieldErrors) {
        setFieldErrors(payload.fieldErrors);
        setState({ phase: 'ready', form });
        return;
      }
      if (!response.ok || payload?.ticketId === undefined) {
        throw new Error(payload?.error ?? `Отправка завершилась с HTTP ${response.status}`);
      }
      const ticketId = payload.ticketId;

      let filesNote: string | undefined;
      if (files.length > 0 && ticketId > 0) {
        try {
          const uploaded = [];
          for (const file of files) {
            uploaded.push(await uploadTicketFile(ticketId, file));
          }
          const attachResponse = await fetch(`/api/forms/${encodeURIComponent(slug)}/submissions/attach`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticketId, attachmentIds: uploaded.map((item) => item.id) }),
          });
          if (!attachResponse.ok) throw new Error('attach failed');
        } catch {
          filesNote = 'Заявка создана, но часть файлов не загрузилась — оператор уточнит детали в переписке.';
        }
      }
      setState({ phase: 'done', ticketId, filesNote });
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Не удалось отправить форму');
      setState({ phase: 'ready', form });
    }
  };

  if (state.phase === 'loading') {
    return (
      <div className="public-page"><div className="public-page-card public-page-feedback" role="status">
        <LoaderCircle className="spin" size={26} /><strong>Загружаем форму</strong>
      </div></div>
    );
  }

  if (state.phase === 'error') {
    return (
      <div className="public-page"><div className="public-page-card public-page-feedback" role="alert">
        <CircleAlert size={26} /><strong>Форма недоступна</strong><p>{state.message}</p>
      </div></div>
    );
  }

  if (state.phase === 'done') {
    return (
      <div className="public-page"><div className="public-page-card public-page-feedback">
        <CheckCircle2 size={30} className="public-success-icon" />
        <strong>Обращение отправлено</strong>
        {state.ticketId > 0 && <p>Номер вашей заявки — <b>№{state.ticketId}</b>. Ответ придёт на указанный email.</p>}
        {state.ticketId === 0 && <p>Спасибо! Мы получили ваше обращение.</p>}
        {state.filesNote && <p className="public-note">{state.filesNote}</p>}
      </div></div>
    );
  }

  const submitting = state.phase === 'submitting';

  return (
    <div className="public-page">
      <form className="public-page-card" onSubmit={(event) => void submit(event)} noValidate={false}>
        <div className="public-form-heading">
          <span className="brand-mark small" aria-hidden="true"><i /><i /><i /></span>
          <div><h3>{form!.name}</h3>{form!.description && <p>{form!.description}</p>}</div>
        </div>

        {form!.fields.map((field) => (
          <label key={field.id} className="public-field">
            <span>{field.label}{field.required && <b> *</b>}</span>
            {field.type === 'textarea' ? (
              <textarea rows={4} required={field.required} placeholder={field.placeholder} value={values[field.id] ?? ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))} />
            ) : field.type === 'select' ? (
              <select required={field.required} value={values[field.id] ?? ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))}>
                <option value="" disabled>Выберите вариант</option>
                {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            ) : field.type === 'checkbox' ? (
              <span className="public-checkbox">
                <input type="checkbox" checked={values[field.id] === 'true'}
                  onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.checked ? 'true' : '' }))} />
                <span>{field.placeholder ?? 'Подтверждаю'}</span>
              </span>
            ) : field.type === 'file' ? (
              <span className="public-files">
                <input ref={fileInput} type="file" multiple hidden
                  onChange={(event) => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
                <button type="button" className="public-file-button" onClick={() => fileInput.current?.click()}>
                  <Plus size={14} />Прикрепить файл
                </button>
                {files.map((file) => (
                  <span className="public-file-chip" key={`${file.name}-${file.size}`}>
                    <FileText size={13} />{file.name} · {formatFileSize(file.size)}
                    <button type="button" aria-label={`Убрать файл ${file.name}`}
                      onClick={() => setFiles((current) => current.filter((item) => item !== file))}><X size={12} /></button>
                  </span>
                ))}
              </span>
            ) : (
              <input type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'}
                required={field.required} placeholder={field.placeholder} value={values[field.id] ?? ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))} />
            )}
            {fieldErrors[field.id] && <small className="public-field-error" role="alert">{fieldErrors[field.id]}</small>}
          </label>
        ))}

        {/* Honeypot: скрыто от людей, боты заполняют — такие отправки отбрасываются на сервере. */}
        <input className="hp-field" tabIndex={-1} autoComplete="off" aria-hidden="true"
          value={honeypot} onChange={(event) => setHoneypot(event.target.value)} name="company" />

        {submitError && <p className="public-field-error" role="alert">{submitError}</p>}

        <button type="submit" className="button button-primary public-submit" disabled={submitting}>
          {submitting ? <LoaderCircle className="spin" size={16} /> : <Send size={15} />}
          {submitting ? 'Отправляем…' : 'Создать заявку'}
        </button>
        <small className="public-legal">Нажимая кнопку, вы соглашаетесь с политикой обработки данных.</small>
      </form>
    </div>
  );
}
