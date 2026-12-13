import { useI18n } from './i18n';
import { describePartial } from './partialReading';
import type { PartialReading } from './partialReading';
import './status.css';

export function ScanStatus({
  busy,
  reading,
  onOpen,
}: {
  busy: boolean;
  reading: PartialReading;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  if (busy) return <span className="status-scanning">{t('Scanning…')}</span>;
  if (!reading.partial) return null;
  return (
    <button
      className="status-partial tone-warning"
      data-key="partial"
      title={describePartial(reading)}
      onClick={onOpen}
    >
      {t('Partial scan')}
    </button>
  );
}
