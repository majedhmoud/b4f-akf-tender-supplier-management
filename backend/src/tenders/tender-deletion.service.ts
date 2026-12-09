import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { notFound } from '../auth/access.service.js';
import { validateBody } from '../common/errors/validate-body.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FileStorage } from '../storage/file-storage.js';
import { TenderRevisionQueryDto } from './dto/manage-input.dto.js';
import { assertEditable, statusChanged } from './tender-rules.js';

@Injectable()
export class TenderDeletionService {
  private readonly logger = new Logger(TenderDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: FileStorage,
  ) {}

  async remove(
    actorId: string,
    tenderId: string,
    query: unknown,
    requestId: string | undefined,
    audience: 'employee' | 'officer' | 'admin',
  ): Promise<void> {
    const employeeOnly = audience === 'employee';
    const keys = await this.prisma.$transaction(async (tx) => {
      // Use the same tender-first lock order as publishing and committee staffing.
      await tx.$queryRaw`SELECT id FROM tenders WHERE id = ${tenderId}::uuid FOR UPDATE`;
      const tender = await tx.tender.findFirst({
        where: { id: tenderId, ...(employeeOnly && { requestedByUserId: actorId }) },
        select: { id: true, status: true, revision: true },
      });
      if (!tender) throw notFound();
      if (tender.status !== 'draft' && (employeeOnly || tender.status !== 'accepted')) {
        throw audience === 'admin' ? notFound() : statusChanged(tender.status);
      }
      assertEditable(tender, tender.status, (query as { revision?: unknown } | null)?.revision);
      await validateBody(TenderRevisionQueryDto, query);

      const documents = await tx.document.findMany({
        where: { tenderLink: { tenderId } },
        select: { storageKey: true },
      });
      await tx.document.deleteMany({ where: { tenderLink: { tenderId } } });
      await tx.committeeAssignment.deleteMany({ where: { tenderId } });
      await tx.tenderCommittee.deleteMany({ where: { tenderId } });
      await tx.tender.delete({ where: { id: tenderId } });
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'tender.deleted',
          resourceType: 'tender',
          resourceId: tenderId,
          context: { previousStatus: tender.status },
          requestId,
        },
        tx,
      );
      return documents.map(({ storageKey }) => storageKey);
    });

    const cleanup = await Promise.allSettled(keys.map((key) => this.storage.delete(key)));
    if (cleanup.some((result) => result.status === 'rejected')) {
      this.logger.warn(`Some files of deleted tender ${tenderId} could not be removed`);
    }
  }
}
