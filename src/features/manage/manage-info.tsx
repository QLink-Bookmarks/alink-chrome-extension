import type { ManageLeafProps } from './manage-panel';

export function ManageInfo({
  link,
  hostname,
  folder,
}: ManageLeafProps & {
  hostname: string;
  folder: string;
}) {
  const savedOn = new Date(link.createdAt).toLocaleDateString('en-CA').replaceAll('-', '.');

  return (
    <div className="manage-body">
      <dl className="manage-facts">
        <dt>제목</dt>
        <dd dir="auto">
          <strong>{link.title}</strong>
        </dd>
        <dt>주소</dt>
        <dd>{hostname}</dd>
        <dt>저장한 날</dt>
        <dd>{savedOn}</dd>
      </dl>
      <dl className="manage-folder">
        <dt>폴더</dt>
        <dd dir="auto">{folder}</dd>
      </dl>
    </div>
  );
}
