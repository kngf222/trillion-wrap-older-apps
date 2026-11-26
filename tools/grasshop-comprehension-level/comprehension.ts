export interface ComprehensionLevel {
  label: string;
  color: string;
  range: [number, number];
  icon: string;
}

export const comprehensionLevels: ComprehensionLevel[] = [
  {
    label: 'Expert Understanding',
    color: 'success',
    range: [90, 100],
    icon: 'Trophy'
  },
  {
    label: 'Strong Understanding',
    color: 'success',
    range: [75, 89],
    icon: 'CheckCircle'
  },
  {
    label: 'Good Understanding',
    color: 'warning',
    range: [60, 74],
    icon: 'ThumbsUp'
  },
  {
    label: 'Basic Understanding',
    color: 'warning',
    range: [40, 59],
    icon: 'AlertCircle'
  },
  {
    label: 'Limited Understanding',
    color: 'destructive',
    range: [20, 39],
    icon: 'AlertTriangle'
  },
  {
    label: 'Needs Review',
    color: 'destructive',
    range: [0, 19],
    icon: 'XCircle'
  }
];

export function getComprehensionLevel(score: number): ComprehensionLevel {
  return comprehensionLevels.find(
    level => score >= level.range[0] && score <= level.range[1]
  ) || comprehensionLevels[comprehensionLevels.length - 1];
} 