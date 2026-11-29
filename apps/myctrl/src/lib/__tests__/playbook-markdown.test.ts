import { describe, expect, it } from 'vitest';
import { getAllTechnologyGuides, getTechnologyById, AWS_RSC_DATA } from '@/data/technology-guides';
import { techPlaybookSectionToMarkdown, techPlaybookToMarkdown } from '../playbook-markdown';

describe('playbook-markdown serializers', () => {
  it('serializes a standard technology playbook with commands, sources, and mappings', () => {
    const okta = getTechnologyById('okta');
    expect(okta).toBeDefined();

    const md = techPlaybookToMarkdown(okta!);
    expect(md).toContain('# Okta Security Playbook');
    expect(md).toContain('Canonical URL: https://myctrl.tools/playbooks/okta');
    expect(md).toContain('Markdown URL: https://myctrl.tools/playbooks/okta.md');
    expect(md).toContain('## Authoritative Sources');
    expect(md).toContain('## Mapped Security Controls');
  });

  it('serializes hardening playbook sections and actions when present', () => {
    const withPlaybook = getAllTechnologyGuides().find((g) => g.playbook && g.playbook.sections.length > 0);
    expect(withPlaybook).toBeDefined();

    const md = techPlaybookToMarkdown(withPlaybook!);
    expect(md).toContain('## Hardening Playbook');
    expect(md).toContain(withPlaybook!.playbook!.sections[0].title);
  });

  it('serializes cloud playbook sub-sections including FedRAMP RSC requirements', () => {
    const aws = getTechnologyById('aws');
    expect(aws).toBeDefined();
    const rscSection = aws?.sections?.find((s) => Boolean(s.rscServiceId));
    expect(rscSection).toBeDefined();

    const rscData = AWS_RSC_DATA[rscSection!.rscServiceId!];
    const md = techPlaybookSectionToMarkdown(aws!, rscSection!, rscData);
    expect(md).toContain(`# ${aws!.name} — ${rscSection!.title}`);
    expect(md).toContain(`https://myctrl.tools/playbooks/cloud/aws/${rscSection!.id}.md`);
    if (rscData) {
      expect(md).toContain(rscData.serviceName);
    }
  });
});
