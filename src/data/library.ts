/** The Community Library's videos, shared by the Library page and the Hub. */

export type VideoCategory = "all" | "interview" | "sprint" | "presentation" | "creative";

export interface Video {
  id: string;
  youtubeId: string;
  title: string;
  description: string;
  duration: string;
  date: string;
  category: VideoCategory;
  featured?: boolean;
}

export const videos: Video[] = [
  {
    id: "1",
    youtubeId: "xBSBCsCp0jY",
    title: "Interview with Dr. Pinnaree Tea-makorn: Scenarios for AI in Community Driven Education",
    description: "An in-depth conversation exploring how AI can shape community-driven education models and what scenarios we should prepare for.",
    duration: "1:04:46",
    date: "2024",
    category: "interview",
    featured: true,
  },
  {
    id: "2",
    youtubeId: "VcTeZAf0aeU",
    title: "The Case Against Death",
    description: "A thought-provoking discussion on longevity, mortality, and the philosophical implications for education and lifelong learning.",
    duration: "1:32:23",
    date: "2024",
    category: "presentation",
    featured: true,
  },
  {
    id: "3",
    youtubeId: "5vAxRAqLsHQ",
    title: "XR & VR Use Cases in Education",
    description: "Presented at the 2025 EducateforLife commUnity kickoff — exploring immersive technologies and their potential in learning environments.",
    duration: "26:24",
    date: "2024",
    category: "presentation",
  },
  {
    id: "4",
    youtubeId: "w_JlMnJSg9Y",
    title: "How to Create and Grow a Virtual Community-of-Practice (VCoP)",
    description: "A deep dive into the Educatefor.Life case study — lessons learned in building and sustaining a virtual community of practice.",
    duration: "23:19",
    date: "2024",
    category: "presentation",
  },
  {
    id: "5",
    youtubeId: "MrNWKbk-Nc0",
    title: "Meet San José de Las Vegas and the MDE Challenge",
    description: "Discover the MDE Challenge initiative presented at the EducateforLife 2025 Kickoff event.",
    duration: "13:03",
    date: "2024",
    category: "sprint",
  },
  {
    id: "6",
    youtubeId: "tZQ-Bcf2A_g",
    title: "The EdTech Blues",
    description: "A creative musical take on the challenges and joys of educational technology — community storytelling at its finest.",
    duration: "3:20",
    date: "2024",
    category: "creative",
  },
  {
    id: "7",
    youtubeId: "GNNfFTmBsso",
    title: "Welcome to the EducateforLife Sprint",
    description: "Introduction to the EducateforLife Sprint — a $100k innovation & transformation sprint open to all community members.",
    duration: "1:09",
    date: "2018",
    category: "sprint",
  },
];

export const categories: { value: VideoCategory; label: string }[] = [
  { value: "all", label: "All Events" },
  { value: "interview", label: "Interviews" },
  { value: "presentation", label: "Presentations" },
  { value: "sprint", label: "Sprint Sessions" },
  { value: "creative", label: "Creative" },
];

/** YouTube thumbnail for a library video. */
export const thumbnailOf = (v: Video, size: "hqdefault" | "mqdefault" | "maxresdefault" = "hqdefault") =>
  `https://img.youtube.com/vi/${v.youtubeId}/${size}.jpg`;
