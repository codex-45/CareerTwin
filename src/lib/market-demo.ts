import type { JobPosting } from "./jobs";

/**
 * DEMO DATA — hand-written, fictional postings in the shape of Naukri listings.
 * They are always tagged source "demo" and the UI labels them as demo data; they are
 * never presented as fetched from Naukri.
 */
const D = (id: string, title: string, company: string, location: string, experience: string, keySkills: string[], preferredSkills: string[], description: string): JobPosting => ({
  id: `demo-${id}`,
  title,
  company: `${company} (demo)`,
  location,
  experience,
  keySkills,
  preferredSkills,
  description,
  source: "demo",
});

export const DEMO_JOBS: JobPosting[] = [
  D("1", "Software Engineer - Backend", "Example Fintech", "Bengaluru", "0-2 Yrs", ["Java", "Spring Boot", "Microservices", "SQL", "Kafka", "REST APIs"], ["Docker", "AWS"],
    "Build payment services used by merchants across India. Strong knowledge of data structures and algorithms. Experience with Kafka, Redis and PostgreSQL. Good understanding of OOP and system design. Team player with good communication skills."),
  D("2", "Software Developer", "Example Retail Tech", "Bengaluru", "0-3 Yrs", ["Python", "Django", "REST APIs", "Git", "SQL"], ["Celery", "Elasticsearch"],
    "Develop e-commerce catalogue APIs. Hands-on experience with Python, Django and PostgreSQL. Familiarity with Elasticsearch and Docker is a plus. Write unit tests with pytest. Problem-solving mindset."),
  D("3", "Full Stack Developer", "Example SaaS", "Pune", "1-3 Yrs", ["React", "Node.js", "TypeScript", "MongoDB", "Express"], ["Next.js", "GraphQL", "WebSockets"],
    "Ship features end to end in a fast-paced startup. Proficiency in React, TypeScript and Node.js. Experience with MongoDB, GraphQL and WebSockets. Deploy on AWS with CI/CD using GitHub Actions."),
  D("4", "Data Analyst", "Example Insights", "Hyderabad", "0-2 Yrs", ["SQL", "Excel", "Power BI", "Python", "Statistics"], ["Tableau", "Snowflake", "Looker"],
    "Analyse customer funnels and build dashboards. Strong SQL and Excel. Knowledge of Power BI or Tableau. Exposure to Snowflake, dbt and A/B testing preferred. Stakeholder management and attention to detail."),
  D("5", "Machine Learning Engineer", "Example AI Labs", "Bengaluru", "1-4 Yrs", ["Python", "Machine Learning", "PyTorch", "MLOps", "Docker"], ["Kubernetes", "SageMaker", "Databricks"],
    "Train and deploy models for demand forecasting. Experience with PyTorch, scikit-learn and time series. Familiarity with MLflow, Databricks and SageMaker. Strong statistics fundamentals."),
  D("6", "AI Engineer - GenAI", "Example Conversational AI", "Remote", "0-3 Yrs", ["Python", "LLMs", "RAG", "LangChain", "Vector Databases"], ["LlamaIndex", "AI Agents", "FastAPI"],
    "Build retrieval-augmented assistants. Hands-on with Generative AI, LangChain or LlamaIndex, embeddings and vector databases like Pinecone or FAISS. Experience building AI agents and fine-tuning is a plus. Expose services with FastAPI."),
  D("7", "DevOps Engineer", "Example Cloud Services", "Hyderabad", "2-5 Yrs", ["AWS", "Kubernetes", "Terraform", "Docker", "Linux", "CI/CD"], ["Ansible", "Prometheus", "Grafana", "Helm"],
    "Own cloud infrastructure and release pipelines. Experience with Terraform, Kubernetes, Helm and Jenkins. Monitoring with Prometheus and Grafana. Scripting in Bash or Python. Ownership and on-call readiness."),
  D("8", "QA Automation Engineer", "Example Health Tech", "Pune", "1-3 Yrs", ["Selenium", "Java", "TestNG", "API Testing", "SQL"], ["Playwright", "Cypress", "JMeter"],
    "Automate regression suites for a healthcare platform. Strong in Selenium WebDriver with Java and TestNG. Experience with Postman and REST API testing. Knowledge of Playwright or Cypress preferred. Detail-oriented."),
  D("9", "Backend Developer", "Example Logistics", "Gurugram", "1-3 Yrs", ["Go", "PostgreSQL", "Kafka", "gRPC", "Docker"], ["Kubernetes", "Redis"],
    "Design high-throughput shipment tracking services in Golang. Experience with gRPC, Kafka and PostgreSQL. Understanding of distributed systems and microservices. Collaborate with cross-functional teams."),
  D("10", "Frontend Developer", "Example Edtech", "Bengaluru", "0-2 Yrs", ["JavaScript", "React", "HTML", "CSS", "Redux"], ["Tailwind CSS", "Jest", "Webpack"],
    "Build accessible learning interfaces. Strong JavaScript, React and CSS. Experience with Redux, Tailwind and Webpack. Write tests with Jest. Good communication skills."),
  // Deliberate duplicate (same listing re-posted) so the dedup step is visible in the demo.
  D("10b", "Frontend Developer", "Example Edtech", "Bengaluru", "0-2 Yrs", ["JavaScript", "React", "HTML", "CSS", "Redux"], ["Tailwind CSS", "Jest", "Webpack"],
    "Build accessible learning interfaces. Strong JavaScript, React and CSS. Experience with Redux, Tailwind and Webpack. Write tests with Jest. Good communication skills."),
];
