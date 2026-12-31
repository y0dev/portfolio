export interface BibleReading {
  id: string;
  date: string;
  day: number;
  week: number;
  month: number;
  year: number;
  readings: {
    title: string;
    reference: string;
    description?: string;
    text?: string;
  }[];
  ot?: {
    reference: string;
    description: string;
  };
  psalm?: {
    reference: string;
    description: string;
  } | null;
  nt?: {
    reference: string;
    description: string;
  };
  advent?: {
    reference: string;
    description: string;
  };
  notes?: string;
  completed?: boolean;
}

// fallow-ignore-next-line unused-type
export interface AdventBibleReading {
  id: string;
  date: string;
  day: number;
  week: number;
  month: number;
  year: number;
}

export interface ReadingPlan {
  name: string;
  description: string;
  year: number;
  startDate: string;
  readings: BibleReading[];
  source: string;
}

// Import reading plan data from JSON
import readingPlanData from './bible-reading-plan.json';
import { daysBetween, getPlanStart, getPlanYear, toDateKey } from '@/utils/reading-dates';
import adventReadingPlanData from './advent-bible-reading-plan.json';

export function generateAdventBibleReadingPlan(year?: number): ReadingPlan {
  const readings: BibleReading[] = [];
  const targetYear = year ?? new Date().getFullYear();
  
  // Advent starts on December 1st and ends on December 25th (25 days)
  const startDate = new Date(targetYear, 11, 1); // Month 11 = December (0-indexed)
  const endDate = new Date(targetYear, 11, 25); // December 25th
  
  let dayCounter = 1;
  const currentDate = new Date(startDate);

  // Calculate which week of December we're in (for week numbering)
  const firstDayOfMonth = new Date(targetYear, 11, 1);
  const firstDayOfWeek = firstDayOfMonth.getDay(); // 0 = Sunday, 1 = Monday, etc.
  const daysFromMonday = firstDayOfWeek === 0 ? 6 : firstDayOfWeek - 1; // Convert to Monday = 0
  const weekNumber = Math.floor((1 + daysFromMonday) / 7) + 1;
  
  while (currentDate <= endDate) {
    // Get the Advent reading for this day (day 1 = Dec 1, day 25 = Dec 25)
    const adventDay = dayCounter;
    const planEntry = adventReadingPlanData[adventDay - 1]; // Array is 0-indexed
    
    if (planEntry && planEntry.reading) {
      const { reading } = planEntry;
      
      // Calculate current week number
      const daysSinceStart = daysBetween(startDate, currentDate);
      const currentWeek = weekNumber + Math.floor(daysSinceStart / 7);
      
      // Combine all readings into a single reference string
      const referenceParts = reading.readings.map(r => r.reference);
      const combinedReference = referenceParts.join('; ');
      
      // Combine descriptions
      const descriptionParts = reading.readings.map(r => r.description).filter(Boolean);
      const combinedDescription = descriptionParts.join(', ');
      
      readings.push({
        id: `advent-reading-${dayCounter}`,
        date: toDateKey(currentDate),
        day: dayCounter,
        week: currentWeek,
        month: 12, // December
        year: targetYear,
        readings: reading.readings.map(r => ({
          title: reading.title,
          reference: r.reference,
          description: r.description
        })),
        advent: {
          reference: reading.readings[0]?.reference || '',
          description: reading.readings[0]?.description || ''
        },
        completed: false
      });
    }
    
    dayCounter++;
    // Move to next day
    currentDate.setDate(currentDate.getDate() + 1);
  }
  
  return {
    name: "Advent Bible Reading Plan",
    description: "A 25-day Advent Bible reading plan that walks through the promises, prophecies, and foreshadowings in Scripture that help us understand who our Savior Jesus is and the significance of His incarnation.",
    year: targetYear,
    startDate: toDateKey(startDate),
    readings,
    source: "https://www.precept.org/2025/11/advent-bible-reading-plan-for-2025/"
  };
}

// Generate the 5-day plan for a plan year and the one after it, so the calendar can look ahead.
// Each year restarts at reading 1 on its own week 1.
export function generateBibleReadingPlan(year?: number): ReadingPlan {
  const readings: BibleReading[] = [];
  const targetYear = year ?? getPlanYear(new Date());

  for (const planYear of [targetYear, targetYear + 1]) {
    const planStart = getPlanStart(planYear);

    readingPlanData.forEach(({ week, day, reading }, index) => {
      const currentDate = new Date(planStart);
      currentDate.setDate(planStart.getDate() + (week - 1) * 7 + (day - 1));
      
      // Combine OT, Psalm, and NT into a single reference string
      const referenceParts: string[] = [];
      if (reading.ot) {
        referenceParts.push(reading.ot.reference);
      }
      if (reading.psalm) {
        referenceParts.push(reading.psalm.reference);
      }
      if (reading.nt) {
        referenceParts.push(reading.nt.reference);
      }
      const combinedReference = referenceParts.join('; ');
      
      // Combine descriptions
      const descriptionParts: string[] = [];
      if (reading.ot) {
        descriptionParts.push(reading.ot.description);
      }
      if (reading.psalm) {
        descriptionParts.push(reading.psalm.description);
      }
      if (reading.nt) {
        descriptionParts.push(reading.nt.description);
      }
      const combinedDescription = descriptionParts.join(', ');
      
      // Generate title from references
      const titleParts: string[] = [];
      if (reading.ot) {
        const otBook = reading.ot.reference.split(' ')[0];
        titleParts.push(otBook);
      }
      if (reading.psalm) {
        titleParts.push('Psalms');
      }
      if (reading.nt) {
        const ntBook = reading.nt.reference.split(' ')[0];
        titleParts.push(ntBook);
      }
      const title = titleParts.join(' & ');
      
      readings.push({
        id: `reading-${planYear}-${index + 1}`,
        date: toDateKey(currentDate),
        day: index + 1,
        week,
        month: currentDate.getMonth() + 1,
        year: currentDate.getFullYear(),
        readings: [{
          title: title,
          reference: combinedReference,
          description: combinedDescription
        }],
        ot: reading.ot || undefined,
        psalm: reading.psalm || null,
        nt: reading.nt || undefined,
        completed: false
      });
    });
  }
  
  return {
    name: "5-Day Bible Reading Plan",
    description: "A comprehensive Bible reading plan that covers the entire Bible in one year, reading 5 days per week.",
    year: targetYear,
    startDate: toDateKey(getPlanStart(targetYear)),
    readings,
    source: "https://www.fivedaybiblereading.com/wp-content/uploads/2026/12/2027-Five-Day-Bible-Reading-Schedule-starts-January-3.pdf"
  };
}

// Legacy reading patterns removed - now using JSON data

// fallow-ignore-next-line unused-export
export const bibleReadingPlan = generateBibleReadingPlan();
