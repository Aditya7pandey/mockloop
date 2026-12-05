import { extractText, getDocumentProxy } from 'unpdf';
import mammoth from 'mammoth';
import { chatJson } from '../llm/json.js';

const MAX_RESUME_CHARS = 14000;

export async function extractResumeText(buffer, filename = '', mimetype = '') {
  const name = filename.toLowerCase();
  if (mimetype === 'application/pdf' || name.endsWith('.pdf')) {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return normalize(text);
  }
  if (name.endsWith('.docx') || mimetype.includes('wordprocessingml')) {
    const { value } = await mammoth.extractRawText({ buffer });
    return normalize(value);
  }
  if (name.endsWith('.txt') || name.endsWith('.md') || mimetype.startsWith('text/')) {
    return normalize(buffer.toString('utf8'));
  }
  throw Object.assign(new Error('Unsupported file type. Upload a PDF, DOCX, or TXT resume.'), { status: 400 });
}

function normalize(t) {
  return String(t || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Keyword dictionary used for the no-LLM fallback and to sanity-check the LLM output.
const SKILL_DICTIONARY = [
  'Python', 'Java', 'JavaScript', 'TypeScript', 'C++', 'C#', 'Go', 'Golang', 'Rust', 'Kotlin', 'Swift', 'Scala', 'Ruby', 'PHP', 'SQL', 'Bash',
  'React', 'Next.js', 'Angular', 'Vue', 'Redux', 'HTML', 'CSS', 'Tailwind', 'Node.js', 'Express', 'NestJS', 'Django', 'Flask', 'FastAPI', 'Spring', 'Spring Boot', '.NET',
  'GraphQL', 'REST', 'gRPC', 'Microservices', 'Kafka', 'RabbitMQ', 'Redis', 'PostgreSQL', 'MySQL', 'MongoDB', 'DynamoDB', 'Cassandra', 'Elasticsearch', 'Snowflake', 'BigQuery',
  'AWS', 'Azure', 'GCP', 'EC2', 'S3', 'Lambda', 'EKS', 'ECS', 'CloudFormation', 'Terraform', 'Ansible', 'Pulumi', 'Docker', 'Kubernetes', 'Helm', 'Jenkins', 'GitHub Actions', 'GitLab CI', 'ArgoCD',
  'Prometheus', 'Grafana', 'Datadog', 'ELK', 'Linux', 'Nginx', 'Istio',
  'Spark', 'PySpark', 'Airflow', 'dbt', 'Hadoop', 'Flink', 'Databricks', 'Pandas', 'NumPy',
  'Machine Learning', 'Deep Learning', 'PyTorch', 'TensorFlow', 'scikit-learn', 'Keras', 'NLP', 'Computer Vision', 'LLM', 'RAG', 'LangChain', 'LlamaIndex', 'Hugging Face', 'Transformers',
  'Vector Database', 'Pinecone', 'FAISS', 'Chroma', 'Weaviate', 'OpenAI', 'Fine-tuning', 'LoRA', 'MLflow', 'Kubeflow', 'SageMaker', 'Prompt Engineering', 'Agents',
  'Data Structures', 'Algorithms', 'System Design', 'Git', 'CI/CD', 'Jest', 'Cypress', 'Webpack', 'Vite',
];

function keywordSkills(text) {
  const found = new Set();
  for (const skill of SKILL_DICTIONARY) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (re.test(text)) found.add(skill);
  }
  return [...found];
}

function heuristicProfile(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const name = lines.find((l) => /^[A-Za-z][A-Za-z .'-]{2,40}$/.test(l) && l.split(' ').length <= 4) || '';
  const years = [...text.matchAll(/(\d{1,2})\+?\s*(?:years|yrs)/gi)].map((m) => Number(m[1]));
  return {
    name,
    headline: '',
    totalYearsExperience: years.length ? Math.max(...years) : null,
    seniorityGuess: null,
    skills: keywordSkills(text),
    experience: [],
    projects: [],
    education: [],
    achievements: [],
    suggestedRoles: [],
    summary: '',
    parsedWith: 'keywords',
  };
}

const ROLE_IDS = ['sde', 'frontend', 'ai_engineer', 'ml_data_scientist', 'data_engineer', 'cloud_engineer', 'devops_sre'];

export async function parseResume(text) {
  const resumeText = text.slice(0, MAX_RESUME_CHARS);
  const base = heuristicProfile(resumeText);

  const system = 'You extract structured data from resumes. Output only a JSON object. Never invent facts that are not in the resume.';
  const user = `Extract this resume into JSON with exactly these keys:
{
  "name": string,
  "headline": string (one line, e.g. "Backend engineer, 3 yrs, Java/Spring"),
  "totalYearsExperience": number or null,
  "seniorityGuess": "intern" | "junior" | "mid" | "senior",
  "skills": string[] (technologies, languages, tools - max 40),
  "experience": [{"company": string, "title": string, "duration": string, "highlights": string[] (max 4, keep numbers/metrics)}],
  "projects": [{"name": string, "description": string (1-2 sentences), "tech": string[]}],
  "education": string[],
  "achievements": string[],
  "suggestedRoles": string[] (best-fitting ids from: ${ROLE_IDS.join(', ')}),
  "summary": string (2-3 sentences an interviewer would read before the interview)
}
Do not include email, phone, or address.

RESUME:
"""
${resumeText}
"""`;

  try {
    const { data } = await chatJson({
      task: 'resume',
      temperature: 0.1,
      maxTokens: 2000,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      validate: (o) => (Array.isArray(o.skills) ? null : '"skills" must be an array'),
    });
    const skills = [...new Set([...(data.skills || []).map(String), ...base.skills])].slice(0, 50);
    return {
      name: data.name || base.name,
      headline: data.headline || '',
      totalYearsExperience: Number.isFinite(Number(data.totalYearsExperience)) ? Number(data.totalYearsExperience) : base.totalYearsExperience,
      seniorityGuess: ['intern', 'junior', 'mid', 'senior'].includes(data.seniorityGuess) ? data.seniorityGuess : null,
      skills,
      experience: Array.isArray(data.experience) ? data.experience.slice(0, 8) : [],
      projects: Array.isArray(data.projects) ? data.projects.slice(0, 8) : [],
      education: Array.isArray(data.education) ? data.education.map(String).slice(0, 5) : [],
      achievements: Array.isArray(data.achievements) ? data.achievements.map(String).slice(0, 8) : [],
      suggestedRoles: Array.isArray(data.suggestedRoles) ? data.suggestedRoles.filter((r) => ROLE_IDS.includes(r)) : [],
      summary: data.summary || '',
      parsedWith: 'ai', // which provider parsed it is not shown to users
    };
  } catch (e) {
    console.warn('[resume] LLM extraction failed, using keyword fallback:', e.message);
    return { ...base, parseWarning: 'AI parsing unavailable - extracted skills with keyword matching only.' };
  }
}

/** Compact text version of the profile used inside interview prompts (keeps prompts small). */
export function profileBrief(profile, maxChars = 1800) {
  if (!profile) return 'No resume provided.';
  const parts = [];
  if (profile.name) parts.push(`Name: ${profile.name}`);
  if (profile.headline) parts.push(`Headline: ${profile.headline}`);
  if (profile.totalYearsExperience != null) parts.push(`Experience: ~${profile.totalYearsExperience} years`);
  if (profile.skills?.length) parts.push(`Skills: ${profile.skills.slice(0, 30).join(', ')}`);
  for (const e of (profile.experience || []).slice(0, 4)) {
    parts.push(`- ${e.title || ''} @ ${e.company || ''} (${e.duration || ''}): ${(e.highlights || []).slice(0, 3).join('; ')}`);
  }
  for (const p of (profile.projects || []).slice(0, 4)) {
    parts.push(`- Project "${p.name}": ${p.description || ''} [${(p.tech || []).join(', ')}]`);
  }
  if (profile.summary) parts.push(`Summary: ${profile.summary}`);
  const s = parts.join('\n');
  return s.length > maxChars ? `${s.slice(0, maxChars)}…` : s;
}
