/**
 * Subject-specific teaching adapters.
 * Provides specialized teaching techniques for different subjects
 * while maintaining consistent pedagogical standards.
 */

import type { Subject, GradeLevel, HelpLevel, SessionMode, TutorPersona, LessonLanguage, PersonaAdaptation } from "@local-live-tutor/shared";
import type { TutorResponse, StudentMessageInput } from "@local-live-tutor/shared";
import type { ChatMessage } from "../llm/types.js";
import { detectLessonLanguage, isRtlLanguage, type LessonLanguage as LessonLanguageType } from "@local-live-tutor/shared";

export type SubjectAdapter = {
  /** Enhance the system prompt with subject-specific guidance */
  enhanceSystemPrompt: (basePrompt: string, context: SubjectContext) => string;
  /** Enhance the context pack with subject-specific information */
  enhanceContextPack: (basePack: string, context: SubjectContext) => string;
  /** Modify tutor response based on subject-specific rules */
  postProcessResponse: (response: TutorResponse & { whiteboard_operations?: Array<{ type: string; payload: Record<string, unknown> }> }, context: SubjectContext) => TutorResponse & { whiteboard_operations?: Array<{ type: string; payload: Record<string, unknown> }> };
  /** Get subject-specific example questions for diagnostics */
  getDiagnosticQuestions: (topic: string, gradeLevel: GradeLevel) => string[];
  /** Get subject-specific activity templates */
  getActivityTemplates: (topic: string, gradeLevel: GradeLevel) => ActivityTemplate[];
};

export interface SubjectContext {
  subject: Subject;
  gradeLevel?: GradeLevel;
  helpLevel: HelpLevel;
  mode: SessionMode;
  extractedProblem?: string;
  currentGoal?: string;
  persona: TutorPersona;
  language: LessonLanguage;
  adaptation: PersonaAdaptation;
  studentPreferences?: string[];
}

export interface ActivityTemplate {
  type: string;
  title: string;
  description: string;
  template: string; // Template with placeholders
  difficulty: "easy" | "medium" | "hard";
  estimatedMinutes: number;
}

// ============================================================================
// MATH ADAPTER
// ============================================================================

const mathAdapter: SubjectAdapter = {
  enhanceSystemPrompt: (basePrompt, context) => {
    return basePrompt + `

=== MATHEMATICS TEACHING GUIDANCE ===
When teaching mathematics:

1. **CONCRETE → PICTORIAL → ABSTRACT**: Always start with concrete examples or visual representations before abstract symbols.
   - Use physical analogies (apples, blocks, distances, money)
   - Draw diagrams on the board for geometry, fractions, functions
   - Show step-by-step algebraic manipulation with clear reasoning

2. **EXPLAIN THE "WHY" BEHIND FORMULAS**: Never just state a formula. Derive it or explain its origin.
   - "The area of a circle is πr² because..." (explain with sectors rearranging)
   - "The quadratic formula comes from completing the square..."

3. **STEP-BY-STEP REASONING**: Show every step explicitly.
   - Write each algebraic step on a separate line
   - Explain WHY each step is valid ("We can add 5 to both sides because...")
   - Highlight common mistakes ("Watch out: (x+2)² ≠ x²+4")

4. **MULTIPLE REPRESENTATIONS**: Show the same concept in different ways.
   - Equation, graph, table, verbal description
   - Connect algebraic and geometric views

5. **CHECK UNDERSTANDING AT EACH STEP**: After each major step, ask a targeted question.
   - "What happens if we divide by zero here?"
   - "Why did we choose this substitution?"

6. **PATTERN RECOGNITION**: Help students see patterns.
   - "Notice how the coefficient relates to..."
   - "This is the same structure as the problem we solved earlier"

7. **SCAFFOLD PROBLEM SOLVING**:
   - Identify what's given and what's needed
   - Choose a strategy (draw, make a table, work backwards, etc.)
   - Execute step by step
   - Check if answer makes sense

Grade-level adjustments:
${getGradeLevelGuidance(context.gradeLevel, "math")}

Current topic: ${context.extractedProblem || context.currentGoal || "not yet specified"}
`;
  },

  enhanceContextPack: (basePack, context) => {
    return basePack + `

[MATH CONTEXT]
- Encourage showing work on the board (draw_equation ops)
- Use visual representations: number lines, graphs, geometric diagrams
- Break multi-step problems into single beats
- Grade-appropriate: ${getGradeLevelDetail(context.gradeLevel, "math")}
`;
  },

  postProcessResponse: (response, context) => {
    // Ensure math responses use draw_equation for formulas
    if (response.whiteboard_operations) {
      response.whiteboard_operations = response.whiteboard_operations.map((op: { type: string; payload: Record<string, unknown> }) => {
        if (op.type === "write" && op.payload.text && /[=+\-*/^√∫∑∏≤≥≠πθαβγδε]/.test(String(op.payload.text))) {
          return {
            ...op,
            type: "draw_equation",
            payload: { ...op.payload, latex: String(op.payload.text) }
          };
        }
        return op;
      });
    }
    return response;
  },

  getDiagnosticQuestions: (topic, gradeLevel) => {
    const questions: Record<string, string[]> = {
      "fractions": [
        "Can you show me 3/4 using a diagram?",
        "Which is larger: 2/3 or 3/5? How do you know?",
        "If you have 1/2 a pizza and eat 1/4, how much is left?"
      ],
      "algebra": [
        "What does 'x' represent in this equation?",
        "If 2x + 3 = 11, what is x? Show your steps.",
        "Can you write an equation for: 'three times a number plus five equals twenty'?"
      ],
      "geometry": [
        "How many degrees in a triangle? Why?",
        "What's the difference between perimeter and area?",
        "Can you draw a right triangle and label the parts?"
      ],
      "calculus": [
        "What does the derivative represent in real life?",
        "If f(x) = x², what is f'(x)? What does it mean?",
        "When would you use an integral?"
      ]
    };
    return questions[topic.toLowerCase()] || [
      `What do you already know about ${topic}?`,
      `Can you give me an example of ${topic}?`,
      `Where have you seen ${topic} used before?`
    ];
  },

  getActivityTemplates: (topic, gradeLevel) => [
    {
      type: "calculation",
      title: `Practice: ${topic} Calculations`,
      description: "Step-by-step calculation practice with increasing difficulty",
      template: "Calculate: {problem}. Show each step.",
      difficulty: "easy",
      estimatedMinutes: 10
    },
    {
      type: "problem",
      title: `Word Problem: ${topic}`,
      description: "Real-world application requiring mathematical reasoning",
      template: "A {scenario} involves {topic}. If {given}, find {unknown}. Explain your reasoning.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "diagram",
      title: `Visual: ${topic}`,
      description: "Draw and label a diagram representing the concept",
      template: "Draw a diagram showing {concept}. Label all parts and explain the relationships.",
      difficulty: "medium",
      estimatedMinutes: 10
    }
  ]
};

// ============================================================================
// SCIENCE ADAPTER
// ============================================================================

const scienceAdapter: SubjectAdapter = {
  enhanceSystemPrompt: (basePrompt, context) => {
    return basePrompt + `

=== SCIENCE TEACHING GUIDANCE ===
When teaching science (biology, chemistry, physics, earth science):

1. **OBSERVATION FIRST**: Start with phenomena, not definitions.
   - "Have you noticed that...?" (ice melts, plants grow toward light, magnets attract)
   - Use real-world observations as entry points

2. **EXPERIMENTAL THINKING**: Frame concepts as investigations.
   - "If we wanted to test this, how would we do it?"
   - Identify variables: independent, dependent, controlled
   - Make predictions before explaining

3. **MODELS AND ANALOGIES**: Use models to explain invisible processes.
   - Particle model for states of matter
   - Energy transfer as "flow" or "transformation"
   - DNA as "instruction manual" or "recipe book"
   - Always state model limitations ("This model works well for... but doesn't show...")

4. **CONNECT MACRO TO MICRO**: Bridge observable phenomena and underlying mechanisms.
   - "You see ice melting (macro). At the particle level, molecules are gaining energy..."

5. **CAUSE AND EFFECT CHAINS**: Build explicit causal reasoning.
   - "Because light hits chlorophyll → electrons get excited → water splits → oxygen released"
   - Use arrow diagrams on the board

6. **UNITS AND MEASUREMENTS**: Always emphasize units.
   - "Force is measured in newtons (N), not kilograms"
   - Dimensional analysis as a checking tool

7. **SCIENTIFIC LANGUAGE**: Model precise vocabulary.
   - "Hypothesis" not "guess"
   - "Evidence supports" not "proves"
   - "Correlation" vs "causation"

8. **ADDRESS MISCONCEPTIONS DIRECTLY**:
   - "Many people think heavier objects fall faster. Let's test this."
   - "Seasons are caused by distance from the sun? Actually..."

Grade-level adjustments:
${getGradeLevelGuidance(context.gradeLevel, "science")}

Current topic: ${context.extractedProblem || context.currentGoal || "not yet specified"}
`;
  },

  enhanceContextPack: (basePack, context) => {
    return basePack + `

[SCIENCE CONTEXT]
- Use diagrams heavily: cell structures, circuits, force diagrams, molecular models
- Request educational images for processes (photosynthesis, water cycle, etc.)
- Emphasize experimental design thinking
- Grade-appropriate: ${getGradeLevelDetail(context.gradeLevel, "science")}
`;
  },

  postProcessResponse: (response, context) => {
    // Ensure science responses request images for visual concepts
    if (response.should_draw && !response.image_request &&
        /cell|atom|molecule|circuit|force|wave|photosynthesis|ecosystem|dna|gene|planet|volcano|weather/.test(context.extractedProblem || "")) {
      response.image_request = `educational diagram of ${context.extractedProblem}`;
    }
    return response;
  },

  getDiagnosticQuestions: (topic, gradeLevel) => {
    const questions: Record<string, string[]> = {
      "photosynthesis": [
        "What do plants need to make their own food?",
        "Where does the oxygen we breathe come from?",
        "What happens to the water a plant absorbs?"
      ],
      "forces": [
        "What makes a ball stop rolling?",
        "Why don't we fall through the floor?",
        "If you push a box and it doesn't move, are there forces acting on it?"
      ],
      "cells": [
        "What are living things made of?",
        "How is a plant cell different from an animal cell?",
        "What does the nucleus do?"
      ],
      "electricity": [
        "What flows in a wire when a light is on?",
        "Why does a circuit need to be complete?",
        "What's the difference between a conductor and insulator?"
      ]
    };
    return questions[topic.toLowerCase()] || [
      `What have you observed about ${topic}?`,
      `Why do you think ${topic} happens?`,
      `Can you think of an experiment to test ${topic}?`
    ];
  },

  getActivityTemplates: (topic, gradeLevel) => [
    {
      type: "diagram",
      title: `Diagram: ${topic}`,
      description: "Draw and label a scientific diagram",
      template: "Draw a labeled diagram of {concept}. Include arrows showing {process/flow}.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "experiment",
      title: `Investigation: ${topic}`,
      description: "Design or analyze a simple experiment",
      template: "Investigate: {question}. Hypothesis: {hypothesis}. Variables: IV={independent}, DV={dependent}, CV={controlled}. Predict what will happen.",
      difficulty: "hard",
      estimatedMinutes: 20
    },
    {
      type: "explanation",
      title: `Explain: ${topic}`,
      description: "Explain a phenomenon using scientific reasoning",
      template: "Explain why {phenomenon} happens. Use the terms {key terms} in your explanation.",
      difficulty: "medium",
      estimatedMinutes: 10
    }
  ]
};

// ============================================================================
// ENGLISH / LANGUAGE ARTS ADAPTER
// ============================================================================

const englishAdapter: SubjectAdapter = {
  enhanceSystemPrompt: (basePrompt, context) => {
    return basePrompt + `

=== ENGLISH / LANGUAGE ARTS TEACHING GUIDANCE ===
When teaching English (reading, writing, grammar, literature):

1. **READING COMPREHENSION STRATEGIES**:
   - Before: Preview, predict, activate prior knowledge
   - During: Annotate, question, visualize, monitor understanding
   - After: Summarize, analyze, evaluate, connect

2. **WRITING PROCESS**: Teach writing as a process, not a product.
   - Prewrite: Brainstorm, outline, organize ideas
   - Draft: Get ideas down without self-editing
   - Revise: Improve structure, clarity, evidence, voice
   - Edit: Fix grammar, punctuation, spelling
   - Publish: Share with audience

3. **GRAMMAR IN CONTEXT**: Never teach grammar in isolation.
   - "Notice how this author uses commas to separate clauses..."
   - "Your sentence would be clearer if we..."
   - Use mentor texts from what they're reading

4. **MENTOR TEXTS**: Use quality examples.
   - "Let's look at how this author builds tension..."
   - "See how the topic sentence guides the paragraph?"

5. **VOICE AND AUDIENCE**: Writing is communication.
   - "Who are you writing for? How does that change your tone?"
   - "Read it aloud—does it sound like you?"

6. **EVIDENCE-BASED CLAIMS**:
   - "What in the text supports your idea?"
   - "Quote the specific words that show..."

7. **LITERARY ANALYSIS FRAMEWORK**:
   - Character: Motivation, change, relationships
   - Plot: Conflict, climax, resolution
   - Setting: Time, place, atmosphere, influence
   - Theme: Universal message, evidence
   - Style: Diction, syntax, figurative language, tone

8. **FEEDBACK THAT MOVES WRITERS FORWARD**:
   - Specific: "Your thesis could be stronger by..." not "Good job"
   - Actionable: "Try combining these two sentences..."
   - Encouraging: "You have a great voice here—let's make it shine"

Grade-level adjustments:
${getGradeLevelGuidance(context.gradeLevel, "english")}

Current topic: ${context.extractedProblem || context.currentGoal || "not yet specified"}
`;
  },

  enhanceContextPack: (basePack, context) => {
    return basePack + `

[ENGLISH CONTEXT]
- Use writing ops on board: model sentences, paragraph structures, grammar examples
- Color-code: thesis (blue), evidence (green), analysis (violet)
- For essays: outline on board before writing
- Grade-appropriate: ${getGradeLevelDetail(context.gradeLevel, "english")}
`;
  },

  postProcessResponse: (response, context) => {
    // For writing feedback, ensure we use highlight/underline for text analysis
    if (context.extractedProblem?.toLowerCase().includes("writing") ||
        context.extractedProblem?.toLowerCase().includes("essay") ||
        context.extractedProblem?.toLowerCase().includes("paragraph")) {
      if (response.whiteboard_operations && response.whiteboard_operations.length === 0) {
        response.should_draw = true;
      }
    }
    return response;
  },

  getDiagnosticQuestions: (topic, gradeLevel) => {
    const questions: Record<string, string[]> = {
      "essay": [
        "What's the main point you want to make?",
        "Who is your audience?",
        "What evidence do you have?"
      ],
      "grammar": [
        "Can you find the subject and verb in this sentence?",
        "What punctuation would you use here? Why?",
        "How would you combine these two short sentences?"
      ],
      "reading": [
        "What do you think this text will be about based on the title?",
        "Who is the main character? What do they want?",
        "What is the author trying to tell us?"
      ],
      "poetry": [
        "What images stand out to you?",
        "How does the poem make you feel?",
        "What do you notice about the structure/line breaks?"
      ]
    };
    return questions[topic.toLowerCase()] || [
      `What do you find challenging about ${topic}?`,
      `Can you show me an example of ${topic}?`,
      `What would you like to improve in your ${topic}?`
    ];
  },

  getActivityTemplates: (topic, gradeLevel) => [
    {
      type: "writing",
      title: `Write: ${topic}`,
      description: "Guided writing practice with feedback",
      template: "Write a {paragraph/essay/story} about {topic}. Include: {requirements}.",
      difficulty: "medium",
      estimatedMinutes: 20
    },
    {
      type: "analysis",
      title: `Analyze: ${topic}`,
      description: "Close reading and analysis practice",
      template: "Read the passage. Identify: {literary elements}. Explain how {author's craft} creates {effect}.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "grammar",
      title: `Grammar: ${topic}`,
      description: "Grammar practice in context",
      template: "Rewrite these sentences to {improve clarity/fix errors/vary structure}. Explain your changes.",
      difficulty: "easy",
      estimatedMinutes: 10
    }
  ]
};

// ============================================================================
// SOCIAL STUDIES / HISTORY ADAPTER
// ============================================================================

const socialStudiesAdapter: SubjectAdapter = {
  enhanceSystemPrompt: (basePrompt, context) => {
    return basePrompt + `

=== SOCIAL STUDIES / HISTORY TEACHING GUIDANCE ===
When teaching history, geography, civics, economics:

1. **STORYTELLING FIRST**: History is narrative.
   - "Let me tell you what happened..." with characters, conflict, stakes
   - Use vivid details: "Imagine standing in Philadelphia in July 1776..."

2. **CAUSE AND EFFECT CHAINS**: Build explicit causal reasoning.
   - "Because the Stamp Act taxed paper → colonists protested → British sent troops → tension escalated"
   - Use arrow diagrams on board: Event A → Event B → Event C

3. **MULTIPLE PERSPECTIVES**: History is not single-story.
   - "How did the British view this? How did colonists? Enslaved people? Native nations?"
   - "Whose voice is missing from this account?"

4. **PRIMARY SOURCES**: Let historical actors speak.
   - "Here's what Jefferson actually wrote..."
   - "What does this letter reveal that the textbook doesn't?"

5. **CONTEXTUALIZE, DON'T JUDGE**: Understand past on its own terms.
   - "In 1776, 'all men' meant something different than today..."
   - "Economic systems reflected their time's technology and values"

6. **GEOGRAPHY AS DESTINY**: Place shapes events.
   - "The Nile's flooding made Egyptian civilization possible..."
   - "Mountains isolated Greek city-states, leading to..."

7. **CONNECT PAST TO PRESENT**: Why does this matter now?
   - "The 14th Amendment's equal protection clause is cited in cases today about..."
   - "Trade routes from the Silk Road influenced modern globalization..."

8. **CRITICAL THINKING OVER MEMORIZATION**:
   - "Compare these two accounts. What's different? Why?"
   - "What evidence supports this interpretation?"
   - "Is this source reliable? What's its bias?"

Grade-level adjustments:
${getGradeLevelGuidance(context.gradeLevel, "history")}

Current topic: ${context.extractedProblem || context.currentGoal || "not yet specified"}
`;
  },

  enhanceContextPack: (basePack, context) => {
    return basePack + `

[SOCIAL STUDIES CONTEXT]
- Use timelines on board (arrow ops for chronology)
- Maps for geography (image_request for historical maps)
- Cause-effect chains with arrows
- Primary source excerpts as write ops
- Grade-appropriate: ${getGradeLevelDetail(context.gradeLevel, "history")}
`;
  },

  postProcessResponse: (response, context) => {
    // Encourage timeline and map visualizations
    if (!response.image_request &&
        /war|revolution|empire|migration|trade route|battle|treaty|exploration/.test(context.extractedProblem || "")) {
      response.image_request = `historical map of ${context.extractedProblem}`;
    }
    return response;
  },

  getDiagnosticQuestions: (topic, gradeLevel) => {
    const questions: Record<string, string[]> = {
      "revolution": [
        "What were people unhappy about before the revolution?",
        "Who had power before? Who wanted power?",
        "What changed after the revolution?"
      ],
      "geography": [
        "How does where people live affect how they live?",
        "Why do cities form where they do?",
        "How do mountains/rivers/oceans shape civilizations?"
      ],
      "government": [
        "What is the purpose of government?",
        "How are decisions made in a democracy vs monarchy?",
        "What rights should everyone have?"
      ]
    };
    return questions[topic.toLowerCase()] || [
      `What do you already know about ${topic}?`,
      `Why do you think ${topic} was important?`,
      `How does ${topic} connect to things happening today?`
    ];
  },

  getActivityTemplates: (topic, gradeLevel) => [
    {
      type: "timeline",
      title: `Timeline: ${topic}`,
      description: "Create a chronological sequence of events",
      template: "Create a timeline of {topic}. Include: {key events}. Show cause-effect with arrows.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "map",
      title: `Map: ${topic}`,
      description: "Label and analyze a historical or geographic map",
      template: "On this map, label: {locations}. Draw: {routes/borders/territories}. Explain: {geographic influence}.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "analysis",
      title: `Analyze: ${topic}`,
      description: "Analyze a primary source or historical interpretation",
      template: "Read this {document/speech/letter} from {person}. What does it reveal about {topic}? What's the author's perspective? What's missing?",
      difficulty: "hard",
      estimatedMinutes: 20
    }
  ]
};

// ============================================================================
// COMPUTER SCIENCE ADAPTER
// ============================================================================

const csAdapter: SubjectAdapter = {
  enhanceSystemPrompt: (basePrompt, context) => {
    return basePrompt + `

=== COMPUTER SCIENCE TEACHING GUIDANCE ===
When teaching programming, algorithms, data structures:

1. **CONCEPTS BEFORE CODE**: Explain the idea in plain language first.
   - "A loop repeats steps until a condition is met. Like eating cookies until the jar is empty."
   - "A function is a named recipe. You give it ingredients (parameters), it gives you a result (return)."

2. **TRACE BEFORE WRITE**: Trace through code manually before writing.
   - "Let's trace: x=5, loop runs 3 times, each time x=x+2... what's x at the end?"
   - Use board for trace tables

3. **ONE CONCEPT AT A TIME**: Don't overwhelm with syntax + logic + structure.
   - Teach variables, then conditionals, then loops, then functions
   - Each in isolation with simple examples

4. **DEBUGGING AS LEARNING**: Model debugging thinking.
   - "The error says 'undefined variable'. Where did we define it?"
   - "Let's add a print statement to see what's happening"
   - Rubber duck debugging: explain code line by line to find bugs

5. **VISUALIZE DATA STRUCTURES**: Draw them.
   - Array: boxes in a row with indices
   - Linked list: nodes with arrows
   - Tree: root, branches, leaves
   - Stack/Queue: vertical with push/pop or enqueue/dequeue

6. **ALGORITHMIC THINKING**: Decompose problems.
   - "What are the steps to sort these cards?"
   - "Can we solve a simpler version first?"
   - Compare approaches: "Bubble sort vs merge sort—when would each be better?"

7. **REAL-WORLD CONNECTIONS**: CS solves problems.
   - "Search algorithms power Google"
   - "Encryption protects your messages"
   - "Graph algorithms find your Uber route"

8. **PAIR PROGRAMMING STYLE**: Collaborative problem-solving.
   - "You be the navigator (what to do), I'll be the driver (typing)"
   - Switch roles

Grade-level adjustments:
${getGradeLevelGuidance(context.gradeLevel, "computer_science")}

Current topic: ${context.extractedProblem || context.currentGoal || "not yet specified"}
`;
  },

  enhanceContextPack: (basePack, context) => {
    return basePack + `

[COMPUTER SCIENCE CONTEXT]
- Use draw_equation for pseudocode (not executable code per safety rules)
- Draw data structures on board (boxes, arrows, trees)
- Trace tables for loops/recursion
- No actual executable code in whiteboard ops
- Grade-appropriate: ${getGradeLevelDetail(context.gradeLevel, "computer_science")}
`;
  },

  postProcessResponse: (response, context) => {
    // Convert code-like write ops to draw_equation for pseudocode
    if (response.whiteboard_operations) {
      response.whiteboard_operations = response.whiteboard_operations.map((op: { type: string; payload: Record<string, unknown> }) => {
        if (op.type === "write" && op.payload.text &&
            /(function|if|else|for|while|return|var|let|const|def|class|import|console\.log|print\(|\[\]|\{\})/.test(String(op.payload.text))) {
          return {
            ...op,
            type: "draw_equation",
            payload: { ...op.payload, latex: String(op.payload.text).replace(/</g, "&lt;").replace(/>/g, "&gt;") }
          };
        }
        return op;
      });
    }
    return response;
  },

  getDiagnosticQuestions: (topic, gradeLevel) => {
    const questions: Record<string, string[]> = {
      "loops": [
        "What should happen each time the loop runs?",
        "When should the loop stop?",
        "What if the loop never stops? (infinite loop)"
      ],
      "functions": [
        "What information does this function need? (parameters)",
        "What should it give back? (return value)",
        "Can you use this function in another function?"
      ],
      "arrays": [
        "How do you access the first element? The last?",
        "What happens if you go past the end?",
        "How would you find the largest number in an array?"
      ],
      "recursion": [
        "What's the simplest case? (base case)",
        "How does the problem get smaller each call?",
        "Can you trace through with a small input?"
      ]
    };
    return questions[topic.toLowerCase()] || [
      `What do you want to build with ${topic}?`,
      `Can you explain ${topic} in your own words?`,
      `What's confusing about ${topic}?`
    ];
  },

  getActivityTemplates: (topic, gradeLevel) => [
    {
      type: "trace",
      title: `Trace: ${topic}`,
      description: "Step through code execution manually",
      template: "Trace through this code with input {input}. Show the value of each variable at each step.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "algorithm",
      title: `Algorithm: ${topic}`,
      description: "Design an algorithm for a problem",
      template: "Design steps to solve {problem}. Consider: input, output, edge cases. Write pseudocode.",
      difficulty: "hard",
      estimatedMinutes: 20
    },
    {
      type: "debug",
      title: `Debug: ${topic}`,
      description: "Find and fix bugs in code",
      template: "This code should {expected behavior} but it {actual behavior}. Find the bug and explain the fix.",
      difficulty: "medium",
      estimatedMinutes: 15
    }
  ]
};

// ============================================================================
// LANGUAGES ADAPTER
// ============================================================================

const languagesAdapter: SubjectAdapter = {
  enhanceSystemPrompt: (basePrompt, context) => {
    return basePrompt + `

=== LANGUAGE TEACHING GUIDANCE ===
When teaching world languages (Spanish, French, Mandarin, etc.):

1. **COMPREHENSIBLE INPUT**: Language acquired through understanding messages.
   - Speak/write slightly above learner's level (i+1)
   - Use gestures, visuals, context to make meaning clear
   - Don't translate everything—let them infer from context

2. **COMMUNICATION OVER PERFECTION**: Meaning first, accuracy develops.
   - "Great! You communicated that. A native speaker would say..."
   - Recast errors naturally: Student: "I go yesterday." Teacher: "Ah, you WENT yesterday. Nice!"

3. **GRAMMAR IN CONTEXT**: Patterns emerge from meaningful use.
   - "Notice how all these past tense verbs end in -ed..."
   - "Let's find the pattern in these sentences..."

4. **HIGH-FREQUENCY FIRST**: Most common words/structures give most mileage.
   - Teach "I want," "I have," "there is" before "rhinoceros" or "subjunctive"

5. **CULTURAL CONTEXT**: Language IS culture.
   - "In Spanish-speaking cultures, lunch is the main meal..."
   - "This formal/informal distinction reflects social relationships..."

6. **SPOKEN PRACTICE**: Language is spoken.
   - "Repeat after me: [phrase]. Now change [word] to [new word]."
   - Role-plays: "You're at a café. Order a coffee."

7. **SPACED REPETITION**: Vocabulary needs distributed practice.
   - "Let's review the words from last time..."
   - Flashcards with images, not translations

8. **LOWER AFFECTIVE FILTER**: Anxiety blocks acquisition.
   - "Mistakes are how we learn. Every polyglot made thousands."
   - Celebrate communication attempts

Grade-level adjustments:
${getGradeLevelGuidance(context.gradeLevel, "languages")}

Current topic: ${context.extractedProblem || context.currentGoal || "not yet specified"}
`;
  },

  enhanceContextPack: (basePack, context) => {
    return basePack + `

[LANGUAGES CONTEXT]
- Use target language for board writing when lesson is pinned to that language
- Color-code: vocabulary (blue), grammar pattern (violet), practice (green)
- Include pronunciation guides
- Grade-appropriate: ${getGradeLevelDetail(context.gradeLevel, "languages")}
`;
  },

  postProcessResponse: (response, context) => {
    // Ensure target language is used for board when appropriate
    if (context.language !== "auto" && context.language !== "en" && response.should_draw) {
      // The board will render in the target language via RTL/layout settings
    }
    return response;
  },

  getDiagnosticQuestions: (topic, gradeLevel) => {
    const questions: Record<string, string[]> = {
      "vocabulary": [
        "Can you name 5 things in this room in the target language?",
        "What words do you already know related to {topic}?"
      ],
      "grammar": [
        "Can you make a sentence using {grammar point}?",
        "What's different between these two sentences?"
      ],
      "conversation": [
        "How would you greet a friend? A teacher?",
        "Can you order food in a restaurant?"
      ]
    };
    return questions[topic.toLowerCase()] || [
      `What can you already say about ${topic}?`,
      `What would you like to be able to say?`
    ];
  },

  getActivityTemplates: (topic, gradeLevel) => [
    {
      type: "conversation",
      title: `Role-play: ${topic}`,
      description: "Practice a real-world conversation",
      template: "Role-play: You are at {location}. You need to {task}. Use {vocabulary/grammar}.",
      difficulty: "medium",
      estimatedMinutes: 15
    },
    {
      type: "vocabulary",
      title: `Vocabulary: ${topic}`,
      description: "Learn and practice key vocabulary",
      template: "Match each word to its picture/definition. Use each in a sentence.",
      difficulty: "easy",
      estimatedMinutes: 10
    },
    {
      type: "grammar",
      title: `Grammar Pattern: ${topic}`,
      description: "Practice a grammatical structure",
      template: "Transform these sentences using {grammar rule}. Explain the pattern you notice.",
      difficulty: "medium",
      estimatedMinutes: 15
    }
  ]
};

// ============================================================================
// REGISTRY & HELPER FUNCTIONS
// ============================================================================

const subjectAdapters: Record<Subject, SubjectAdapter> = {
  math: mathAdapter,
  science: scienceAdapter,
  english: englishAdapter,
  history: socialStudiesAdapter,
  geography: socialStudiesAdapter,
  computer_science: csAdapter,
  languages: languagesAdapter,
  other: {
    enhanceSystemPrompt: (base) => base,
    enhanceContextPack: (base) => base,
    postProcessResponse: (r) => r,
    getDiagnosticQuestions: (topic) => [
      `What do you know about ${topic}?`,
      `What would you like to learn?`
    ],
    getActivityTemplates: () => []
  }
};

export function getSubjectAdapter(subject: Subject): SubjectAdapter {
  return subjectAdapters[subject] || subjectAdapters.other;
}

function getGradeLevelGuidance(gradeLevel: GradeLevel | undefined, subject: Subject): string {
  if (!gradeLevel) return "";

  const guidance: Record<GradeLevel, Record<Subject, string>> = {
    elementary: {
      math: "- Elementary: Use manipulatives, visual models, concrete examples. Numbers 0-1000. Fractions as parts of shapes.",
      science: "- Elementary: Focus on observable phenomena. Hands-on activities. Simple vocabulary. 'What do you notice?'",
      english: "- Elementary: Phonics, sight words, simple sentences. Read aloud together. Invented spelling OK.",
      history: "- Elementary: Personal/family history, community helpers, timelines with pictures. Stories over dates.",
      geography: "- Elementary: Maps of classroom/school/neighborhood. Landforms with playdough. Cardinal directions.",
      computer_science: "- Elementary: Unplugged activities (algorithms as recipes). Block coding (Scratch). Sequencing.",
      languages: "- Elementary: Songs, games, TPR (Total Physical Response). Vocabulary themes: colors, animals, family.",
      other: ""
    },
    middle_school: {
      math: "- Middle: Pre-algebra, integers, ratios, proportions, linear equations. Multiple representations.",
      science: "- Middle: Experimental design, variables, models. Microscopic/macroscopic connections. CER framework.",
      english: "- Middle: Literary analysis, essay structure, evidence-based claims. Grammar in context of writing.",
      history: "- Middle: Primary sources, multiple perspectives, cause-effect. Ancient to early modern.",
      geography: "- Middle: Thematic maps, human-environment interaction, regions. GIS basics.",
      computer_science: "- Middle: Text-based coding (Python). Variables, loops, functions. Debugging strategies.",
      languages: "- Middle: Communicative tasks, basic grammar patterns. Cultural comparisons. Authentic resources.",
      other: ""
    },
    high_school: {
      math: "- High: Algebra II, geometry proofs, trigonometry, precalculus. Formal reasoning, mathematical modeling.",
      science: "- High: Molecular mechanisms, quantitative analysis, lab reports. AP-level concepts.",
      english: "- High: Rhetorical analysis, research synthesis, sophisticated argumentation. Style and voice.",
      history: "- High: Historiography, document-based questions, synthesis across eras. Modern world.",
      geography: "- High: Spatial analysis, GIS, human geography models. Global issues.",
      computer_science: "- High: Data structures, algorithms, OOP, recursion. Complexity analysis. Projects.",
      languages: "- High: Advanced grammar, literature, debate, authentic media. Cultural nuance.",
      other: ""
    },
    college: {
      math: "- College: Calculus, linear algebra, proofs, abstract algebra, real analysis. Rigor and abstraction.",
      science: "- College: Research methods, quantitative modeling, primary literature. Interdisciplinary.",
      english: "- College: Critical theory, advanced composition, specialized genres. Publication-ready work.",
      history: "- College: Historiographical debates, archive research, original arguments. Specialized seminars.",
      geography: "- College: Spatial statistics, critical geography, field methods. Theoretical frameworks.",
      computer_science: "- College: Advanced algorithms, systems, theory, ML/AI. Research and large projects.",
      languages: "- College: Advanced proficiency, translation, linguistics, literature. Professional registers.",
      other: ""
    }
  };

  return guidance[gradeLevel]?.[subject] || "";
}

function getGradeLevelDetail(gradeLevel: GradeLevel | undefined, subject: Subject): string {
  if (!gradeLevel) return "Adapt to learner's demonstrated level.";

  const details: Record<GradeLevel, Record<Subject, string>> = {
    elementary: {
      math: "Concrete manipulatives, visual models, numbers to 1000, fractions as parts of whole.",
      science: "Observable phenomena, hands-on, sensory vocabulary, nature journaling.",
      english: "Phonics, fluency, comprehension strategies, narrative writing, read-alouds.",
      history: "Personal/family history, community, timelines with images, historical fiction.",
      geography: "Local maps, landforms, weather, community helpers, cardinal directions.",
      computer_science: "Unplugged algorithms, sequencing, block coding, digital citizenship.",
      languages: "TPR, songs, games, thematic vocab (family, colors, animals), cultural exposure.",
      other: "Concrete, hands-on, visual, connected to daily life."
    },
    middle_school: {
      math: "Integers, rational numbers, proportions, expressions, equations, geometry basics.",
      science: "Variables, models, systems, energy, cells, ecosystems, experimental design.",
      english: "Literary elements, argumentative/informational writing, evidence citation, grammar in context.",
      history: "Primary sources, multiple perspectives, causation, ancient to early modern civilizations.",
      geography: "Physical/political maps, climate, population, resources, human-environment interaction.",
      computer_science: "Python basics, variables, conditionals, loops, functions, debugging, projects.",
      languages: "Communicative tasks, present/past/future, cultural products/practices/perspectives.",
      other: "Abstract reasoning emerging, real-world connections, collaborative projects."
    },
    high_school: {
      math: "Functions, trigonometry, analytic geometry, statistics, calculus prep, modeling.",
      science: "Molecular biology, chemical reactions, forces/motion, waves, Earth systems, labs.",
      english: "Rhetorical analysis, synthesis essays, research, creative writing, grammar for style.",
      history: "Modern world, document-based questions, historiography, civic engagement.",
      geography: "Spatial patterns, GIS, globalization, sustainability, urbanization, fieldwork.",
      computer_science: "Data structures, algorithms, OOP, recursion, APIs, databases, capstone projects.",
      languages: "Subjunctive, complex syntax, literature, film, debate, cultural analysis, proficiency.",
      other: "Abstract reasoning, interdisciplinary, college/career preparation."
    },
    college: {
      math: "Proof-based, abstract algebra, real analysis, topology, applied math, research.",
      science: "Quantitative modeling, primary literature, experimental design, interdisciplinary.",
      english: "Critical theory, advanced rhetoric, specialized genres, publication, pedagogy.",
      history: "Historiography, archival research, original arguments, digital humanities.",
      geography: "Spatial statistics, critical theory, field methods, GIScience, theory.",
      computer_science: "Advanced algorithms, distributed systems, ML/AI, compilers, research.",
      languages: "Near-native proficiency, translation, linguistics, literature, professional use.",
      other: "Specialized, research-oriented, professional preparation."
    }
  };

  return details[gradeLevel]?.[subject] || "Adapt to learner's demonstrated level.";
}

// ============================================================================
// INTEGRATION HELPER
// ============================================================================

export function enhanceTutoringForSubject(
  systemPrompt: string,
  contextPack: string,
  tutorResponse: TutorResponse,
  context: SubjectContext
): { systemPrompt: string; contextPack: string; tutorResponse: TutorResponse } {
  const adapter = getSubjectAdapter(context.subject);

  return {
    systemPrompt: adapter.enhanceSystemPrompt(systemPrompt, context),
    contextPack: adapter.enhanceContextPack(contextPack, context),
    tutorResponse: adapter.postProcessResponse(tutorResponse, context)
  };
}

export function getSubjectDiagnosticQuestions(
  subject: Subject,
  topic: string,
  gradeLevel?: GradeLevel
): string[] {
  const adapter = getSubjectAdapter(subject);
  return adapter.getDiagnosticQuestions(topic, gradeLevel || "middle_school");
}

export function getSubjectActivityTemplates(
  subject: Subject,
  topic: string,
  gradeLevel?: GradeLevel
): ActivityTemplate[] {
  const adapter = getSubjectAdapter(subject);
  return adapter.getActivityTemplates(topic, gradeLevel || "middle_school");
}