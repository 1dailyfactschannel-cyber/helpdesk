import { useMemo, useState } from 'react';
import { Check, FolderOpen, FolderPlus, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import type { Ticket, TicketFolder, TicketFolderCriteria } from '../types';
import { EMPTY_FOLDER_CRITERIA } from '../types';
import { trpc } from '../providers/trpc';
import { IconButton, Modal } from './Common';
import { FolderCriteriaEditor } from './FolderCriteriaEditor';
import { cx } from '../lib/utils';
import { countActiveCriteria, matchesFolderCriteria } from '../lib/folderCriteria';

interface TicketFoldersProps {
  tickets: Ticket[];
  activeFolderId: number | null;
  onSelectFolder: (folder: { id: number; criteria: TicketFolderCriteria } | null) => void;
  adHocCriteria: TicketFolderCriteria;
  onAdHocChange: (criteria: TicketFolderCriteria) => void;
  filterOpen: boolean;
  onFilterOpenChange: (open: boolean) => void;
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

type FolderModalState =
  | { mode: 'create'; criteria: TicketFolderCriteria }
  | { mode: 'edit'; folder: TicketFolder }
  | null;

export function TicketFolders({
  tickets,
  activeFolderId,
  onSelectFolder,
  adHocCriteria,
  onAdHocChange,
  filterOpen,
  onFilterOpenChange,
  showToast,
  showError,
}: TicketFoldersProps) {
  const utils = trpc.useUtils();
  const foldersQuery = trpc.folders.list.useQuery(undefined, { refetchInterval: 30_000, retry: 1 });
  const clientsQuery = trpc.clients.overview.useQuery(undefined, { retry: 1, staleTime: 60_000 });

  const [folderModal, setFolderModal] = useState<FolderModalState>(null);
  const [folderName, setFolderName] = useState('');
  const [folderCriteria, setFolderCriteria] = useState<TicketFolderCriteria>(EMPTY_FOLDER_CRITERIA);
  const [filterDraft, setFilterDraft] = useState<TicketFolderCriteria>(adHocCriteria);
  const [saving, setSaving] = useState(false);

  const folders = useMemo(() => foldersQuery.data ?? [], [foldersQuery.data]);
  const assignees = useMemo(
    () => [...new Set(tickets.map((ticket) => ticket.assignee))].sort((a, b) => a.localeCompare(b, 'ru')),
    [tickets],
  );
  const tags = useMemo(
    () => [...new Set(tickets.flatMap((ticket) => ticket.tags))].sort((a, b) => a.localeCompare(b, 'ru')).slice(0, 24),
    [tickets],
  );
  const folderCounts = useMemo(
    () => new Map(folders.map((folder) => [folder.id, tickets.filter((ticket) => matchesFolderCriteria(ticket, folder.criteria)).length])),
    [folders, tickets],
  );

  const createMutation = trpc.folders.create.useMutation({
    onSuccess: async () => { await utils.folders.list.invalidate(); },
  });
  const updateMutation = trpc.folders.update.useMutation({
    onSuccess: async () => { await utils.folders.list.invalidate(); },
  });
  const deleteMutation = trpc.folders.delete.useMutation({
    onSuccess: async () => { await utils.folders.list.invalidate(); },
  });

  const openCreateModal = (prefill?: TicketFolderCriteria) => {
    setFolderName('');
    setFolderCriteria(prefill ?? EMPTY_FOLDER_CRITERIA);
    setFolderModal({ mode: 'create', criteria: prefill ?? EMPTY_FOLDER_CRITERIA });
  };

  const openEditModal = (folder: TicketFolder) => {
    setFolderName(folder.name);
    setFolderCriteria(folder.criteria);
    setFolderModal({ mode: 'edit', folder });
  };

  const saveFolder = async () => {
    if (!folderModal || saving) return;
    setSaving(true);
    try {
      if (folderModal.mode === 'create') {
        const created = await createMutation.mutateAsync({ name: folderName, criteria: folderCriteria });
        showToast('Папка создана', `«${created.name}» следит за условиями в реальном времени`);
        onSelectFolder({ id: created.id, criteria: created.criteria });
      } else {
        const updated = await updateMutation.mutateAsync({
          id: folderModal.folder.id,
          expectedVersion: folderModal.folder.version,
          name: folderName,
          criteria: folderCriteria,
        });
        showToast('Папка обновлена', `«${updated.name}»`);
        if (activeFolderId === updated.id) onSelectFolder({ id: updated.id, criteria: updated.criteria });
      }
      setFolderModal(null);
    } catch (error) {
      if (error instanceof Error && error.message.includes('изменена')) {
        await foldersQuery.refetch();
        const fresh = (await utils.folders.list.fetch()).find((folder) => folderModal.mode === 'edit' && folder.id === folderModal.folder.id);
        if (fresh) {
          setFolderName(fresh.name);
          setFolderCriteria(fresh.criteria);
          setFolderModal({ mode: 'edit', folder: fresh });
        }
        showError('Папка изменилась в другой сессии', new Error('Данные обновлены с сервера. Проверьте условия и повторите сохранение.'));
      } else {
        showError('Не удалось сохранить папку', error);
      }
    } finally {
      setSaving(false);
    }
  };

  const removeFolder = async () => {
    if (!folderModal || folderModal.mode !== 'edit' || saving) return;
    setSaving(true);
    try {
      await deleteMutation.mutateAsync({ id: folderModal.folder.id });
      if (activeFolderId === folderModal.folder.id) onSelectFolder(null);
      setFolderModal(null);
      showToast('Папка удалена', `«${folderModal.folder.name}»`);
    } catch (error) {
      showError('Не удалось удалить папку', error);
    } finally {
      setSaving(false);
    }
  };

  const applyFilter = () => {
    onAdHocChange(filterDraft);
    onFilterOpenChange(false);
    const count = countActiveCriteria(filterDraft);
    showToast(count > 0 ? 'Фильтр применён' : 'Фильтр сброшен', count > 0 ? `Активных условий: ${count}` : undefined);
  };

  const saveFilterAsFolder = () => {
    onFilterOpenChange(false);
    openCreateModal(filterDraft);
  };

  return (
    <>
      <div className="folder-row" aria-label="Папки очереди">
        <span className="folder-row-label"><FolderOpen size={14} aria-hidden="true" />Папки</span>
        {foldersQuery.isError ? (
          <button type="button" className="folder-error" onClick={() => void foldersQuery.refetch()}>
            Не удалось загрузить папки — повторить
          </button>
        ) : (
          <div className="folder-chips">
            {folders.map((folder) => (
              <span key={folder.id} className={cx('folder-chip', activeFolderId === folder.id && 'is-active')}>
                <button
                  type="button"
                  className="folder-chip-main"
                  aria-pressed={activeFolderId === folder.id}
                  title={`${folder.name} · условий: ${countActiveCriteria(folder.criteria)}`}
                  onClick={() => onSelectFolder(activeFolderId === folder.id ? null : { id: folder.id, criteria: folder.criteria })}
                >
                  {activeFolderId === folder.id && <Check size={11} aria-hidden="true" />}
                  {folder.name}
                  <span className="folder-count">{folderCounts.get(folder.id) ?? 0}</span>
                </button>
                <IconButton label={`Изменить папку «${folder.name}»`} className="folder-chip-edit" onClick={() => openEditModal(folder)}>
                  <Pencil size={11} />
                </IconButton>
              </span>
            ))}
            <button type="button" className="folder-add" onClick={() => openCreateModal()}>
              <FolderPlus size={13} aria-hidden="true" />Создать папку
            </button>
          </div>
        )}
      </div>

      <Modal
        open={filterOpen}
        onOpenChange={(open) => {
          onFilterOpenChange(open);
          if (open) setFilterDraft(adHocCriteria);
        }}
        title="Фильтр очереди"
        description="Комбинируйте условия: все выбранные группы работают по И, внутри группы — по ИЛИ. Фильтр можно сохранить как папку."
        className="dialog-wide"
      >
        <FolderCriteriaEditor
          criteria={filterDraft}
          onChange={setFilterDraft}
          clients={clientsQuery.data?.clients ?? []}
          clientsLoading={clientsQuery.isLoading}
          assignees={assignees}
          tags={tags}
        />
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={() => setFilterDraft(EMPTY_FOLDER_CRITERIA)}>
            <RotateCcw size={15} />Сбросить
          </button>
          <button type="button" className="button button-secondary" disabled={countActiveCriteria(filterDraft) === 0} onClick={saveFilterAsFolder}>
            <FolderPlus size={15} />Сохранить как папку
          </button>
          <button type="button" className="button button-primary" onClick={applyFilter}>
            <Check size={15} />Применить{countActiveCriteria(filterDraft) > 0 ? ` (${countActiveCriteria(filterDraft)})` : ''}
          </button>
        </div>
      </Modal>

      <Modal
        open={folderModal !== null}
        onOpenChange={(open) => { if (!open) setFolderModal(null); }}
        title={folderModal?.mode === 'edit' ? `Папка «${folderModal.folder.name}»` : 'Новая папка'}
        description="Папка — это постоянный фильтр: заявки появляются и исчезают в ней автоматически при изменении данных."
        className="dialog-wide"
      >
        <label className="field">
          <span className="field-label">Название папки</span>
          <input
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            placeholder="Например: VIP-клиенты или Только Анна"
            maxLength={120}
            aria-label="Название папки"
          />
        </label>
        <FolderCriteriaEditor
          criteria={folderCriteria}
          onChange={setFolderCriteria}
          clients={clientsQuery.data?.clients ?? []}
          clientsLoading={clientsQuery.isLoading}
          assignees={assignees}
          tags={tags}
        />
        <div className="dialog-actions">
          {folderModal?.mode === 'edit' && (
            <button type="button" className="button button-danger" disabled={saving} onClick={() => void removeFolder()}>
              <Trash2 size={15} />Удалить
            </button>
          )}
          <button
            type="button"
            className="button button-primary"
            disabled={saving || folderName.trim().length < 2 || countActiveCriteria(folderCriteria) === 0}
            onClick={() => void saveFolder()}
          >
            <Check size={15} />{saving ? 'Сохранение…' : folderModal?.mode === 'edit' ? 'Сохранить' : 'Создать папку'}
          </button>
        </div>
      </Modal>
    </>
  );
}
