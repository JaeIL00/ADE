import { useEffect, useState } from "react";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Field, Input } from "../../components/ui/Field.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { MAX_WORKSPACE_NOTE } from "#shared/domain/workspace.mts";
import {
  archive,
  closeWorkspaceDialog,
  mergeFromMenu,
  remove,
  rename,
  saveNote,
  useWorkspaceActions,
} from "./workspace-actions.mts";

// 이름 바꾸기 시트 (열 때마다 새로 그려 지금 이름으로 시작)
const RenameSheet: React.FC<{ readonly id: string; readonly name: string }> = ({ id, name }) => {
  const [value, setValue] = useState(name);
  const submit = (): void => {
    const next = value.trim();
    closeWorkspaceDialog();
    next && next !== name && void rename(id, next);
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => open || closeWorkspaceDialog()}
      title="작업 공간 이름 바꾸기"
      description="레일·전환기에 보이는 이름만 바뀌고 브랜치와 폴더는 그대로입니다."
      actions={
        <>
          <Button variant="secondary" onClick={closeWorkspaceDialog}>
            취소
          </Button>
          <Button variant="primary" disabled={value.trim() === ""} onClick={submit}>
            바꾸기
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label="이름">
          <Input value={value} onChange={(event) => setValue((event.target as HTMLInputElement).value)} autoFocus />
        </Field>
      </form>
    </Sheet>
  );
};

// 메모 시트 (보류 사유 등): 비워서 저장하면 지움, ⌘⏎ 저장
const NoteSheet: React.FC<{ readonly id: string; readonly name: string; readonly note: string }> = ({
  id,
  name,
  note,
}) => {
  const [value, setValue] = useState(note);
  const submit = (text: string): void => {
    closeWorkspaceDialog();
    text.trim() !== note.trim() && void saveNote(id, text);
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => open || closeWorkspaceDialog()}
      title={`${name} 메모`}
      description="레일 아이콘에 메모 표시가 붙고, 마우스를 올리면 내용이 보입니다."
      actions={
        <>
          {note && (
            <Button variant="plain" onClick={() => submit("")}>
              메모 지우기
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="secondary" onClick={closeWorkspaceDialog}>
            취소
          </Button>
          <Button variant="primary" onClick={() => submit(value)}>
            저장
          </Button>
        </>
      }
    >
      <textarea
        aria-label="메모"
        value={value}
        rows={4}
        maxLength={MAX_WORKSPACE_NOTE}
        autoFocus
        placeholder="예: 백엔드 API 확정 전까지 보류 — 커밋 2개 있음, 지우지 말 것"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          const save = event.key === "Enter" && event.metaKey && !event.nativeEvent.isComposing;
          save && event.preventDefault();
          save && submit(value);
        }}
        className="w-full resize-none rounded-md border border-separator-strong bg-surface-raised px-4 py-3 text-body text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-accent"
      />
    </Sheet>
  );
};

/**
 * 작업 공간 메뉴 확인·안내 (설계 6.5 · 17-19·20): 보관·삭제·병합 확인, 이름 바꾸기·메모, 결과 Toast
 */
export const WorkspaceDialogs: React.FC = () => {
  const dialog = useWorkspaceActions((state) => state.dialog);
  const error = useWorkspaceActions((state) => state.error);
  const notice = useWorkspaceActions((state) => state.notice);
  const toast = useToast();
  useEffect(() => {
    error && toast.add(errorToast(error));
    error && useWorkspaceActions.setState({ error: null });
  }, [error, toast]);
  useEffect(() => {
    notice && toast.add({ title: notice, type: "success" });
    notice && useWorkspaceActions.setState({ notice: null });
  }, [notice, toast]);
  return dialog?.kind === "rename" ? (
    <RenameSheet key={dialog.id} id={dialog.id} name={dialog.name} />
  ) : dialog?.kind === "note" ? (
    <NoteSheet key={dialog.id} id={dialog.id} name={dialog.name} note={dialog.note} />
  ) : dialog?.kind === "confirm" || dialog?.kind === "merge" ? (
    <AlertDialog
      open
      onOpenChange={(open) => open || closeWorkspaceDialog()}
      title={dialog.prompt.title}
      description={dialog.prompt.description}
      confirmLabel={dialog.prompt.confirm}
      destructive={dialog.prompt.destructive}
      onConfirm={() => {
        closeWorkspaceDialog();
        dialog.kind === "merge"
          ? void mergeFromMenu(dialog.id)
          : dialog.action === "archive"
            ? void archive(dialog.id, true, dialog.summary)
            : void remove(dialog.id);
      }}
    />
  ) : null;
};
