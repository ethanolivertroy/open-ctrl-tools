import { Badge } from '@/components/ui/badge';
import type { OWASPLLMRisk } from '@/data/types';
import { ControlSection } from './ControlSection';

export function OwaspSections({ control }: { control: OWASPLLMRisk }) {
  return (
    <>
      {/* Vulnerability Types (OWASP LLM only) */}
      {control.vulnerability_types && control.vulnerability_types.length > 0 && (
        <ControlSection title="Vulnerability Types">
          <ul className="space-y-2.5">
            {control.vulnerability_types.map((type, i) => (
              <li key={i} className="text-sm text-foreground/85 leading-relaxed flex gap-2.5">
                <span className="text-primary font-mono text-xs shrink-0 pt-0.5">{i + 1}.</span>
                <span>{type}</span>
              </li>
            ))}
          </ul>
        </ControlSection>
      )}

      {/* Common Impacts (OWASP LLM only) */}
      {control.common_impacts && control.common_impacts.length > 0 && (
        <ControlSection title="Common Impacts">
          <div className="flex flex-wrap gap-2">
            {control.common_impacts.map((impact, i) => (
              <Badge key={i} variant="destructive" className="font-normal">
                {impact}
              </Badge>
            ))}
          </div>
        </ControlSection>
      )}

      {/* Prevention Strategies (OWASP LLM only) */}
      {control.prevention_strategies && control.prevention_strategies.length > 0 && (
        <ControlSection title="Prevention & Mitigation Strategies">
          <ol className="space-y-2.5">
            {control.prevention_strategies.map((strategy, i) => (
              <li key={i} className="text-sm text-foreground/85 leading-relaxed flex gap-2.5">
                <span className="font-mono text-primary text-xs shrink-0 font-semibold pt-0.5">{i + 1}.</span>
                <span>{strategy}</span>
              </li>
            ))}
          </ol>
        </ControlSection>
      )}

      {/* Attack Scenarios (OWASP LLM only) */}
      {control.attack_scenarios && control.attack_scenarios.length > 0 && (
        <ControlSection title="Attack Scenarios">
          <div className="rounded-lg border border-border/60 divide-y divide-border/50 bg-card/30">
            {control.attack_scenarios.map((scenario, i) => (
              <div key={i} className="p-4 space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-destructive">#{i + 1}</span>
                  <span className="font-semibold text-sm text-foreground">{scenario.title}</span>
                </div>
                <p className="text-sm text-foreground/85 leading-relaxed pl-6">
                  {scenario.description}
                </p>
              </div>
            ))}
          </div>
        </ControlSection>
      )}

      {/* MITRE ATLAS Mapping (OWASP LLM only) */}
      {control.mitre_atlas && control.mitre_atlas.length > 0 && (
        <ControlSection title="MITRE ATLAS Mapping">
          <div className="flex flex-wrap gap-2">
            {control.mitre_atlas.map((technique, i) => (
              <a
                key={i}
                href={`https://atlas.mitre.org/techniques/${technique}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block"
              >
                <Badge variant="secondary" className="font-mono hover:bg-secondary/80 transition-colors">
                  {technique}
                </Badge>
              </a>
            ))}
          </div>
        </ControlSection>
      )}

      {/* Related CWEs (OWASP only) */}
      {control.related_cwes && control.related_cwes.length > 0 && (
        <ControlSection title="Related CWEs">
          <div className="flex flex-wrap gap-2">
            {control.related_cwes.map((cwe) => (
              <a
                key={cwe}
                href={`https://cwe.mitre.org/data/definitions/${cwe.replace('CWE-', '')}.html`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block"
              >
                <Badge variant="secondary" className="font-mono hover:bg-secondary/80 transition-colors">
                  {cwe}
                </Badge>
              </a>
            ))}
          </div>
        </ControlSection>
      )}

      {/* References (OWASP LLM only) */}
      {control.references && control.references.length > 0 && (
        <ControlSection title="References">
          <ul className="space-y-2">
            {control.references.map((ref, i) => (
              <li key={i}>
                <a
                  href={ref.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-primary hover:underline flex items-center gap-2 break-words"
                >
                  <span className="text-muted-foreground">•</span>
                  {ref.title}
                </a>
              </li>
            ))}
          </ul>
        </ControlSection>
      )}
    </>
  );
}
