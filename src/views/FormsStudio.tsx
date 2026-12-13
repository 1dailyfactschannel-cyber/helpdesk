import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FormInput,
  LoaderCircle,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type { FormField, FormFieldType, Priority, TicketForm } from '../types';
import { FORM_FIELD_TYPE_LABELS, FORM_FIELD_TYPES, PRIORITIES } from '../types';
import { IconButton } from '../components/Common';
import { copyText, cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface FormsStudioProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

interface Draft {
  name: string;
  description: string;
  priority: Priority;
  fields: FormField[];
}

const NEW_FIELD_LABELS: Record<FormFieldType, string> = {
  text: 'Новое текстовое поле',
  email: 'Дополнительный email',
  phone: 'Телефон для связи',
  textarea: 'Дополнительное описание',
  select: 'Новый список',
  checkbox: 'Согласие на обработку данных',
  file: 'Дополнительное вложение',
};

const DEFAULT_DRAFT: Draft = {
  name: 'Новая форма',
  description: '',
  priority: 'Средний',
  fields: [
    { id: 'name', label: 'Ваше имя', type: 'text', required: true, options: [] },
    { id: 'email', label: 'Email для ответа', type: 'email', required: true, options: [] },
    { id: 'message', label: 'Опишите проблему', type: 'textarea', required: true, options: [] },
  ],
};

function toDraft(form: TicketForm): Draft {
  return {
    name: form.name,
    description: form.description,
    priority: form.priority,
    fields: form.fields.map((field) => ({ ...field, options: [...field.options] })),
  };
}

function isConflict(error: unknown) {
  return error instanceof Error && error.message.includes('уже изменена');
}

export function FormsStudio({ showToast, showError }: FormsStudioProps) {
  const utils = trpc.useUtils();
  const formsQuery = trpc.forms.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const createMutation = trpc.forms.create.useMutation();
  const updateMutation = trpc.forms.update.useMutation();
  const enabledMutation = trpc.forms.setEnabled.useMutation();

  const forms = useMemo(() => formsQuery.data ?? [], [formsQuery.data]);
  const [selectedId, setSelectedId] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [newFieldType, setNewFieldType] = useState<FormFieldType>('text');
  const fieldSeq = useRef(1);

  const selectedForm = selectedId !== null && selectedId !== 'new'
    ? forms.find((form) => form.id === selectedId) ?? null
    : null;

  // Загружаем выбранную форму в черновик; при конфликте версий перечитываем серверные данные.
  useEffect(() => {
    if (selectedId === 'new') {
      setDraft({ ...DEFAULT_DRAFT, fields: DEFAULT_DRAFT.fields.map((field) => ({ ...field, options: [...field.options] })) });
      setDraftVersion(null);
      return;
    }
    if (selectedForm) {
      setDraft(toDraft(selectedForm));
      setDraftVersion(selectedForm.version);
    } else {
      setDraft(null);
      setDraftVersion(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- перечитываем черновик только при смене выбора или версии на сервере
  }, [selectedId, selectedForm?.id, selectedForm?.version]);

  useEffect(() => {
    if (selectedId === null && forms.length > 0) setSelectedId(forms[0]!.id);
  }, [forms, selectedId]);

  const dirty = useMemo(() => {
    if (!draft) return false;
    if (selectedId === 'new') return true;
    if (!selectedForm) return false;
    return JSON.stringify(draft) !== JSON.stringify(toDraft(selectedForm));
  }, [draft, selectedForm, selectedId]);

  const updateField = (id: string, patch: Partial<FormField>) => {
    setDraft((current) => current && ({
      ...current,
      fields: current.fields.map((field) => field.id === id ? { ...field, ...patch } : field),
    }));
  };

  const moveField = (id: string, direction: -1 | 1) => {
    setDraft((current) => {
      if (!current) return current;
      const index = current.fields.findIndex((field) => field.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.fields.length) return current;
      const fields = [...current.fields];
      [fields[index], fields[target]] = [fields[target]!, fields[index]!];
      return { ...current, fields };
    });
  };

  const addField = () => {
    fieldSeq.current += 1;
    const id = `field-${fieldSeq.current}`;
    setDraft((current) => current && ({
      ...current,
      fields: [...current.fields, {
        id,
        label: NEW_FIELD_LABELS[newFieldType],
        type: newFieldType,
        required: false,
        options: newFieldType === 'select' ? ['Вариант 1', 'Вариант 2'] : [],
      }],
    }));
  };

  const save = async () => {
    if (!draft) return;
    try {
      if (selectedId === 'new' || !selectedForm) {
        const created = await createMutation.mutateAsync(draft);
        utils.forms.list.setData(undefined, (current) => [created, ...(current ?? [])]);
        setSelectedId(created.id);
        showToast('Форма создана', `«${created.name}» · адрес /forms/${created.slug}`);
        return;
      }
      const updated = await updateMutation.mutateAsync({
        id: selectedForm.id,
        expectedVersion: draftVersion ?? selectedForm.version,
        patch: draft,
      });
      utils.forms.list.setData(undefined, (current) => current?.map((form) => form.id === updated.id ? updated : form));
      showToast('Форма сохранена', `«${updated.name}» · версия ${updated.version}`);
    } catch (error) {
      showError('Не удалось сохранить форму', error);
      if (isConflict(error)) await formsQuery.refetch();
    }
  };

  const toggleEnabled = async () => {
    if (!selectedForm || dirty) return;
    try {
      const updated = await enabledMutation.mutateAsync({
        id: selectedForm.id,
        expectedVersion: selectedForm.version,
        enabled: !selectedForm.enabled,
      });
      utils.forms.list.setData(undefined, (current) => current?.map((form) => form.id === updated.id ? updated : form));
      showToast(
        updated.enabled ? 'Форма опубликована' : 'Форма снята с публикации',
        updated.enabled ? `Доступна по адресу /forms/${updated.slug}` : 'Публичная страница больше не принимает обращения',
      );
    } catch (error) {
      showError('Не удалось изменить публикацию', error);
      if (isConflict(error)) await formsQuery.refetch();
    }
  };

  const publicUrl = selectedForm ? `${window.location.origin}/forms/${selectedForm.slug}` : '';
  const embedCode = selectedForm
    ? `<iframe src="${publicUrl}" style="width:100%;max-width:560px;height:720px;border:0;border-radius:12px" title="${selectedForm.name}"></iframe>`
    : '';
  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="forms-studio-v2">
      <aside className="forms-list">
        <div className="subsection-heading"><div><h3>Формы</h3><p>Публичные страницы приёма обращений</p></div>
          <IconButton label="Новая форма" onClick={() => setSelectedId('new')}><Plus size={16} /></IconButton>
        </div>
        {formsQuery.isLoading && <div className="empty-state"><LoaderCircle className="spin" size={22} /><strong>Загружаем формы</strong></div>}
        {formsQuery.isError && <div className="empty-state"><FormInput size={22} /><strong>Не удалось загрузить формы</strong><p>{formsQuery.error.message}</p><button type="button" className="button button-secondary" onClick={() => void formsQuery.refetch()}>Повторить</button></div>}
        {formsQuery.isSuccess && forms.length === 0 && <div className="empty-state"><FormInput size={22} /><strong>Форм пока нет</strong><p>Создайте первую форму — обращения с неё станут заявками.</p></div>}
        {forms.map((form) => (
          <button key={form.id} type="button" className={cx('forms-list-item', selectedId === form.id && 'is-active')} onClick={() => setSelectedId(form.id)}>
            <strong>{form.name}</strong>
            <span className="forms-list-meta">
              <i className={cx('forms-status-dot', form.enabled ? 'is-live' : 'is-draft')} />
              {form.enabled ? 'Опубликована' : 'Черновик'} · {form.submissions.toLocaleString('ru-RU')} обращений
            </span>
          </button>
        ))}
      </aside>

      {draft ? (
        <section className="form-builder-panel">
          <div className="editor-heading">
            <div>
              <h2>{selectedId === 'new' ? 'Новая форма' : `Форма «${selectedForm?.name ?? ''}»`}</h2>
              <span>{selectedForm ? `${selectedForm.enabled ? 'Опубликована' : 'Черновик'} · версия ${selectedForm.version}` : 'Заполните поля и сохраните'}</span>
            </div>
            <div className="editor-actions">
              <button type="button" className="button button-secondary" disabled={!dirty || saving} onClick={() => void save()}>
                {saving ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}Сохранить
              </button>
              {selectedForm && (
                <button type="button" className={cx('button', selectedForm.enabled ? 'button-secondary' : 'button-primary')} disabled={dirty || enabledMutation.isPending} onClick={() => void toggleEnabled()}
                  title={dirty ? 'Сначала сохраните изменения' : undefined}>
                  {enabledMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                  {selectedForm.enabled ? 'Снять с публикации' : 'Опубликовать'}
                </button>
              )}
            </div>
          </div>

          <div className="form-builder-columns">
            <div className="form-fields-editor">
              <div className="config-inline-fields">
                <label className="form-field-inline"><span>Название формы</span>
                  <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
                <label className="form-field-inline"><span>Приоритет заявок</span>
                  <select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as Priority })} aria-label="Приоритет заявок из формы">
                    {PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
                  </select></label>
              </div>
              <label className="form-field-inline"><span>Описание на публичной странице</span>
                <input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Опишите вопрос — ответ придёт на вашу почту." /></label>

              <div className="subsection-heading"><div><h3>Поля формы</h3><p>Название, тип, обязательность и порядок</p></div><span>{draft.fields.length}</span></div>
              {draft.fields.map((field, index) => (
                <div className="form-field-card" key={field.id}>
                  <div className="form-field-row">
                    <span className="field-index">{String(index + 1).padStart(2, '0')}</span>
                    <div>
                      <input value={field.label} onChange={(event) => updateField(field.id, { label: event.target.value })} aria-label={`Название поля ${index + 1}`} />
                      <span>{FORM_FIELD_TYPE_LABELS[field.type]}</span>
                    </div>
                    <label className="required-check"><input type="checkbox" checked={field.required} onChange={() => updateField(field.id, { required: !field.required })} /><span>Обязательное</span></label>
                    <span className="form-field-tools">
                      <IconButton label={`Поднять поле ${field.label}`} disabled={index === 0} onClick={() => moveField(field.id, -1)}><ArrowUp size={14} /></IconButton>
                      <IconButton label={`Опустить поле ${field.label}`} disabled={index === draft.fields.length - 1} onClick={() => moveField(field.id, 1)}><ArrowDown size={14} /></IconButton>
                      <IconButton label={`Удалить поле ${field.label}`} disabled={draft.fields.length <= 1}
                        onClick={() => setDraft((current) => current && ({ ...current, fields: current.fields.filter((item) => item.id !== field.id) }))}><Trash2 size={14} /></IconButton>
                    </span>
                  </div>
                  {(field.type === 'text' || field.type === 'email' || field.type === 'phone' || field.type === 'textarea' || field.type === 'checkbox') && (
                    <input className="form-field-placeholder" value={field.placeholder ?? ''} placeholder={field.type === 'checkbox' ? 'Текст рядом с флажком' : 'Подсказка внутри поля (placeholder)'}
                      onChange={(event) => updateField(field.id, { placeholder: event.target.value })} aria-label={`Подсказка поля ${field.label}`} />
                  )}
                  {field.type === 'select' && (
                    <div className="form-field-options">
                      {field.options.map((option, optionIndex) => (
                        <span className="report-chip small is-static" key={`${option}-${optionIndex}`}>{option}
                          <button type="button" aria-label={`Убрать вариант ${option}`}
                            onClick={() => updateField(field.id, { options: field.options.filter((_, i) => i !== optionIndex) })}><Trash2 size={11} /></button>
                        </span>
                      ))}
                      <form className="form-option-add" onSubmit={(event) => {
                        event.preventDefault();
                        const input = event.currentTarget.elements.namedItem('option') as HTMLInputElement;
                        const value = input.value.trim();
                        if (value && !field.options.includes(value)) updateField(field.id, { options: [...field.options, value] });
                        input.value = '';
                      }}>
                        <input name="option" placeholder="Новый вариант" aria-label={`Новый вариант списка ${field.label}`} />
                        <IconButton label="Добавить вариант" type="submit"><Plus size={13} /></IconButton>
                      </form>
                    </div>
                  )}
                </div>
              ))}
              <div className="add-field-row">
                <select value={newFieldType} onChange={(event) => setNewFieldType(event.target.value as FormFieldType)} aria-label="Тип нового поля">
                  {FORM_FIELD_TYPES.map((type) => <option key={type} value={type}>{FORM_FIELD_TYPE_LABELS[type]}</option>)}
                </select>
                <button type="button" className="button button-secondary" onClick={addField}><Plus size={16} />Добавить поле</button>
              </div>
            </div>

            <div className="form-preview-wrap">
              <div className="preview-label"><Eye size={15} />Предпросмотр публичной страницы</div>
              <div className="public-form-preview">
                <div className="public-form-heading">
                  <span className="brand-mark small" aria-hidden="true"><i /><i /><i /></span>
                  <div><h3>{draft.name || 'Без названия'}</h3><p>{draft.description || 'Описание формы появится здесь.'}</p></div>
                </div>
                {draft.fields.map((field) => (
                  <label key={field.id}><span>{field.label || 'Поле без названия'}{field.required && <b> *</b>}</span>
                    {field.type === 'textarea' ? <textarea disabled rows={3} placeholder={field.placeholder || 'Введите текст'} />
                      : field.type === 'select' ? <select disabled><option>{field.options[0] ?? 'Вариант из списка'}</option></select>
                        : field.type === 'checkbox' ? <span className="preview-checkbox"><input type="checkbox" disabled />{field.placeholder || 'Подтверждаю'}</span>
                          : field.type === 'file' ? <span className="preview-file"><Plus size={14} />Прикрепить файл</span>
                            : <input disabled type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'} placeholder={field.placeholder || (field.type === 'email' ? 'name@company.ru' : 'Введите значение')} />}
                  </label>
                ))}
                <button type="button" disabled>Создать заявку</button>
                <small>Нажимая кнопку, вы соглашаетесь с политикой обработки данных.</small>
              </div>

              {selectedForm?.enabled && (
                <div className="form-share">
                  <div className="subsection-heading"><div><h3>Публичный адрес</h3><p>Принимает обращения прямо сейчас</p></div><FileText size={16} /></div>
                  <div className="form-share-actions">
                    <button type="button" className="code-copy" onClick={() => { void copyText(publicUrl); showToast('Ссылка скопирована', publicUrl); }}><code>{publicUrl}</code><Copy size={15} /></button>
                    <a className="button button-secondary" href={publicUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Открыть</a>
                  </div>
                  <button type="button" className="button button-secondary full-width" onClick={() => { void copyText(embedCode); showToast('Код встраивания скопирован', 'Вставьте iframe на страницу сайта'); }}>
                    <ClipboardCheck size={16} />Скопировать код встраивания
                  </button>
                </div>
              )}
              {selectedForm && !selectedForm.enabled && (
                <p className="form-share-hint">После публикации здесь появятся публичная ссылка и код встраивания.</p>
              )}
            </div>
          </div>
        </section>
      ) : (
        !formsQuery.isLoading && <section className="form-builder-panel forms-empty-editor">
          <FormInput size={30} /><strong>Выберите форму или создайте новую</strong>
          <p>Каждая опубликованная форма — отдельная публичная страница, обращения с неё попадают в общую очередь заявок.</p>
        </section>
      )}
    </div>
  );
}
