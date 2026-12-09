'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ManagementFeedback, useManagementAction } from '@/components/manage/ManagementFeedback';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { useEmployeeTendersRemoveTender } from '@/lib/api/generated/employee-tenders/employee-tenders';
import { useManageTendersRemoveTender } from '@/lib/api/generated/tender-management/tender-management';
import { privateKey } from '@/lib/api/query-keys';
import { useSession } from '@/lib/useSession';

export function DeleteTenderAction({
  tenderId,
  revision,
  area,
  reload,
}: {
  tenderId: string;
  revision: number;
  area: 'employee' | 'manage';
  reload: () => Promise<unknown>;
}) {
  const t = useTranslations('DeleteTender');
  const [confirming, setConfirming] = useState(false);
  const action = useManagementAction();
  const client = useQueryClient();
  const router = useRouter();
  const { session } = useSession();
  const employeeDelete = useEmployeeTendersRemoveTender({ mutation: { retry: false } });
  const managedDelete = useManageTendersRemoveTender({ mutation: { retry: false } });
  const deletion = area === 'employee' ? employeeDelete : managedDelete;
  const list = `/${area}/tenders` as const;

  async function remove() {
    await action.run(
      () => deletion.mutateAsync({ tenderId, params: { revision } }),
      async () => {
        await Promise.all(
          ['employee-tenders', 'manage-tenders'].map((key) =>
            client.invalidateQueries({
              queryKey: privateKey(session?.user.id ?? '', [key]),
              refetchType: 'none',
            }),
          ),
        );
        router.replace(list);
      },
    );
  }

  return confirming ? (
    <div
      role="group"
      aria-label={t('confirm')}
      className="w-full space-y-3 rounded-md border border-destructive/50 bg-card p-4"
    >
      <p className="text-sm">{t('warning')}</p>
      <ManagementFeedback
        error={action.error}
        reload={async () => {
          await reload();
          setConfirming(false);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          disabled={action.busy || action.locked}
          onClick={() => void remove()}
        >
          {t(action.busy ? 'deleting' : 'confirm')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={action.busy}
          onClick={() => setConfirming(false)}
        >
          {t('cancel')}
        </Button>
      </div>
    </div>
  ) : (
    <Button type="button" variant="destructive" onClick={() => setConfirming(true)}>
      {t('button')}
    </Button>
  );
}
