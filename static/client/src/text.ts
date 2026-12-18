// Plain-language helpers over ClientRequestView. Client-safe data only.
import type { ClientMilestone, ClientOffer, ClientOption, ClientRequestView } from '../../../src/shared/api.ts';
import { listText } from '../../ui/format.ts';

/** Name of the requested change, e.g. "Advanced reports". */
export function headline(view: ClientRequestView, offer: ClientOffer | null = view.offer): string {
  const names = [...new Set((offer?.options ?? []).flatMap((o) => o.added.map((a) => a.name)))];
  return names.length ? listText(names) : 'Your change request';
}

export const MILESTONE_STATUS: Record<ClientMilestone['status'], string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  done: 'Done',
};

/** Deliverables of the current plan that stay in the release with this option. */
export function staying(view: ClientRequestView, option: ClientOption): ClientMilestone[] {
  const moved = new Set(option.deferred.map((d) => d.deliverableId));
  return view.lastAgreed.milestones.filter((m) => !moved.has(m.deliverableId));
}

export function laterReleaseName(option: ClientOption | undefined): string {
  return option?.deferred[0]?.toReleaseName ?? 'next';
}

/** "move Usage insights and Bulk import to the Next release" or "keep every feature in the launch". */
export function movesText(option: ClientOption): string {
  if (!option.deferred.length) return 'keep every feature in the launch';
  return `move ${listText(option.deferred.map((d) => d.name))} to the ${laterReleaseName(option)} release`;
}

/**
 * The option the client accepted. The client view does not say which one, so a
 * single-option offer answers itself; otherwise the app remembers the client's choice.
 */
export function acceptedOption(view: ClientRequestView, remembered: string | null): ClientOption | null {
  const options = view.offer?.options ?? [];
  if (options.length === 1) return options[0];
  return options.find((o) => o.optionId === remembered) ?? null;
}
