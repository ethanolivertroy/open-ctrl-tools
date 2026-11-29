import type { PciControl } from '@/data/types';
import { ControlSection } from './ControlSection';
import { GuidanceSection } from './shared';

// Rendered above the Control Description section
export function PciCustomizedApproachObjective({ control }: { control: PciControl }) {
  if (!control.customized_approach_objective) return null;
  return (
    <ControlSection title="Customized Approach Objective">
      <p className="text-sm text-foreground/85 leading-relaxed whitespace-pre-wrap border-l-2 border-primary/40 pl-4">
        {control.customized_approach_objective}
      </p>
    </ControlSection>
  );
}

export function PciSections({ control }: { control: PciControl }) {
  return (
    <>
      {/* Applicability Notes (PCI-DSS only) */}
      {control.applicability_notes && (
        <ControlSection title="Applicability Notes">
          <p className="text-sm text-foreground/85 leading-relaxed whitespace-pre-wrap">
            {control.applicability_notes}
          </p>
        </ControlSection>
      )}

      {/* Testing Procedures (PCI-DSS only) */}
      {control.testing_procedures && control.testing_procedures.length > 0 && (
        <ControlSection title="Testing Procedures">
          <div className="rounded-lg border border-border/60 divide-y divide-border/50 bg-card/30">
            {control.testing_procedures.map((proc) => (
              <div key={proc.id} className="flex gap-3 p-3.5">
                <span className="font-mono text-primary text-xs shrink-0 pt-0.5">{proc.id}</span>
                <p className="text-sm text-foreground/85 leading-relaxed">{proc.text}</p>
              </div>
            ))}
          </div>
        </ControlSection>
      )}

      {/* Guidance (PCI-DSS only) - Structured */}
      {control.guidance && (
        <ControlSection title="Guidance">
          <div className="space-y-6">
            <GuidanceSection title="Purpose" content={control.guidance.purpose} />
            <GuidanceSection title="Good Practice" content={control.guidance.good_practice} />
            <GuidanceSection title="Definitions" content={control.guidance.definitions} />
            <GuidanceSection title="Examples" content={control.guidance.examples} />
            <GuidanceSection title="Further Information" content={control.guidance.further_information} />
          </div>
        </ControlSection>
      )}
    </>
  );
}
