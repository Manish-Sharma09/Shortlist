export type Source = 'linkedin' | 'naukri' | 'other';

export type Status = 'saved' | 'applied' | 'interview' | 'offer' | 'rejected';

export const STATUSES: { id: Status; label: string }[] = [
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'interview', label: 'Interview' },
  { id: 'offer', label: 'Offer' },
  { id: 'rejected', label: 'Closed' },
];

export const SOURCE_LABEL: Record<Source, string> = {
  linkedin: 'LinkedIn',
  naukri: 'Naukri',
  other: 'Other',
};

/** Everything we can read from a job page. */
export interface JobDetails {
  source: Source;
  sourceId: string;
  url: string;
  title: string;
  company: string;
  location?: string;
  experience?: string;
  salary?: string;
  postedText?: string;
  postedDaysAgo?: number;
  reposted?: boolean;
  applicants?: number;
  applicantsText?: string;
  validThrough?: string;
  keySkills: string[];
  description: string;
}

/** A job on LinkedIn's "Applied" list. */
export interface AppliedListing {
  sourceId: string;
  title: string;
  company: string;
  location?: string;
  /** From "Applied 3d ago"; undefined when the list gives no time. */
  daysAgo?: number;
}

export type Level = 'high' | 'medium' | 'low';

/** A saved job in the tracker. */
export interface Job extends JobDetails {
  id: string;
  status: Status;
  savedAt: number;
  updatedAt: number;
  appliedAt?: number;
  /** YYYY-MM-DD in local time */
  followUpOn?: string;
  notes: string;
  match?: number | null;
  risk?: Level | null;
  flagCount?: number;
}

export interface Profile {
  resumeText: string;
  resumeFileName?: string;
  yearsExperience?: number;
  minSalaryLpa?: number;
  preferredLocations: string[];
  blockedCompanies: string[];
}

export interface Flag {
  level: Level;
  text: string;
}
