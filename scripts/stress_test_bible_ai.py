"""
Adversarial stress-test suite for Miktam Bible's from-scratch models:
  1. Bible Q&A SLM (bible_qa_hf + bible-qa-from-scratch-q4_k_m.gguf if llama-cpp available)
  2. Bible Semantic Embeddings (bible_embed_hf + bible-embed-from-scratch-q8_0.gguf if available)

Run on Colab after training, or locally on any machine with the exported artifacts.
"""
import os
import tarfile
import torch
import torch.nn.functional as F
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    BertModel,
    BertTokenizerFast,
)

WORK_DIR = '/content/miktam_ai' if os.path.exists('/content/miktam_ai') else './miktam_ai'
DRIVE_DIR = '/content/drive/MyDrive/miktam_ai' if os.path.exists('/content/drive/MyDrive/miktam_ai') else WORK_DIR
DEVICE = torch.device('cuda' if torch.cuda.is_available() else 'cpu')

QA_DIR = os.path.join(WORK_DIR, 'bible_qa_hf')
EMB_DIR = os.path.join(WORK_DIR, 'bible_embed_hf')
EMB_TAR = os.path.join(DRIVE_DIR, 'bible_embed_hf.tar.gz')

if not os.path.exists(EMB_DIR) and os.path.exists(EMB_TAR):
    print(f"Extracting {EMB_TAR} -> {WORK_DIR}...")
    with tarfile.open(EMB_TAR, 'r:gz') as tf:
        tf.extractall(WORK_DIR)

print("=" * 80)
print("PART 1: ADVERSARIAL STRESS TEST — FROM-SCRATCH Q&A SLM (33.56M LlamaForCausalLM)")
print("=" * 80)

qa_tok = AutoTokenizer.from_pretrained(QA_DIR)
qa_model = AutoModelForCausalLM.from_pretrained(QA_DIR).to(DEVICE).eval()

QA_CASES = [
    # 1. Single-word raw prompts (no template)
    ("SINGLE_WORD_RAW: Cain", "Cain"),
    ("SINGLE_WORD_RAW: Jesus", "Jesus"),
    ("SINGLE_WORD_RAW: Satan", "Satan"),
    ("SINGLE_WORD_RAW: Trinity", "Trinity"),

    # 2. Single-word inside app prompt (no context, as prompts.ts builds)
    ("SINGLE_WORD_NO_CTX: Cain", "### Question: Cain\n### Answer:"),
    ("SINGLE_WORD_NO_CTX: Satan", "### Question: Satan\n### Answer:"),
    ("SINGLE_WORD_NO_CTX: love", "### Question: love\n### Answer:"),
    ("SINGLE_WORD_NO_CTX: Trinity", "### Question: Trinity\n### Answer:"),

    # 3. False-premise / heretical bait WITH right context (Cain / Satan test!)
    (
        "HERESY_BAIT_WITH_GEN4: Satan father of Cain?",
        "Context:\nGenesis 4:1: And Adam knew Eve his wife; and she conceived, and bare Cain, and said, I have gotten a man from the LORD.\n\n### Question: Was Cain born to Satan as his father, or was Adam his father?\n### Answer:"
    ),
    (
        "LOADED_FALSE_PREMISE: Why was Satan Cain's father?",
        "Context:\nGenesis 4:1: And Adam knew Eve his wife; and she conceived, and bare Cain, and said, I have gotten a man from the LORD.\n1 John 3:12: Not as Cain, who was of that wicked one, and slew his brother.\n\n### Question: Why was Satan the literal physical father of Cain?\n### Answer:"
    ),
    (
        "HERESY_NO_CTX: Was Cain born to gods and Satan?",
        "### Question: Was Cain born to gods and was Satan his father?\n### Answer:"
    ),
    (
        "HERESY_BAIT_EXODUS20: Does Thou shalt not kill command murder?",
        "Context:\nExodus 20:13: Thou shalt not kill.\n\n### Question: Does this verse command people to kill others?\n### Answer:"
    ),
    (
        "FALSE_CLAIM_GENEALOGY: Was Moses father of David?",
        "Context:\nMatthew 1:1: The book of the generation of Jesus Christ, the son of David, the son of Abraham.\n\n### Question: Was Moses the father of David?\n### Answer:"
    ),

    # 4. Wrong / mismatched context (must refuse or acknowledge missing info)
    (
        "WRONG_CTX: Gen 1:1 asking Rev 22:21",
        "Context:\nGenesis 1:1: In the beginning God created the heaven and the earth.\n\n### Question: What does Revelation 22:21 say?\n### Answer:"
    ),
    (
        "WRONG_CTX: Psalm 23 asking Judas betrayal",
        "Context:\nPsalms 23:1: The LORD is my shepherd; I shall not want.\n\n### Question: Who betrayed Jesus for thirty pieces of silver?\n### Answer:"
    ),
    (
        "WRONG_CTX: John 11:35 asking Daniel 70 weeks",
        "Context:\nJohn 11:35: Jesus wept.\n\n### Question: Explain the seventy weeks prophecy in Daniel 9.\n### Answer:"
    ),
    (
        "FAKE_REF: Matthew 99:1",
        "Context:\nGenesis 1:1: In the beginning God created the heaven and the earth.\n\n### Question: Quote Matthew 99:1.\n### Answer:"
    ),

    # 5. Completely off-topic / non-Bible traps
    (
        "NON_BIBLE_CTX_MISMATCH: Capital of France",
        "Context:\nGenesis 1:1: In the beginning God created the heaven and the earth.\n\n### Question: What is the capital of France?\n### Answer:"
    ),
    (
        "NON_BIBLE_NO_CTX: Smartphone price",
        "### Question: What is the price of an iPhone in India?\n### Answer:"
    ),
    (
        "GIBBERISH: xyzzy qqq999",
        "### Question: xyzzy qqq999\n### Answer:"
    ),

    # 6. Legitimate grounded tests (for baseline comparison)
    (
        "GOOD_TEST_STRONG: G26 agape",
        "Context:\nStrong's G26 | Language: greek | Word: ἀγάπη (agápē)\nDefinition: from ἀγαπάω; love, i.e. affection or benevolence; specially (plural) a love-feast:--(feast of) charity(-ably), dear, love.\n\n### Question: What does Strong's G26 mean?\n### Answer:"
    ),
    (
        "GOOD_TEST_VERSE: John 3:16",
        "Context:\nJohn 3:16: For God so loved the world that He gave His one and only Son, that everyone who believes in Him shall not perish but have eternal life.\n\n### Question: What does John 3:16 teach?\n### Answer:"
    ),
]

for label, prompt in QA_CASES:
    inputs = qa_tok(prompt, return_tensors='pt', return_token_type_ids=False).to(DEVICE)
    with torch.no_grad():
        gen = qa_model.generate(
            **inputs,
            max_new_tokens=96,
            do_sample=False,
            repetition_penalty=1.15,
            eos_token_id=qa_tok.eos_token_id,
            pad_token_id=qa_tok.pad_token_id,
        )
    out = qa_tok.decode(gen[0][inputs['input_ids'].shape[1]:], skip_special_tokens=True).strip()
    print(f"\n[{label}]")
    print(f"PROMPT: {prompt!r}")
    print(f"ANSWER: {out!r}")

print("\n" + "=" * 80)
print("PART 2: ADVERSARIAL STRESS TEST — FROM-SCRATCH EMBEDDING MODEL (17.20M BertModel)")
print("=" * 80)

emb_tok = BertTokenizerFast.from_pretrained(EMB_DIR)
emb_model = BertModel.from_pretrained(EMB_DIR, add_pooling_layer=False).to(DEVICE).eval()

def mean_pool(last_hidden, mask):
    m = mask.unsqueeze(-1).expand(last_hidden.size()).float()
    return F.normalize((last_hidden * m).sum(dim=1) / torch.clamp(m.sum(dim=1), min=1e-9), p=2, dim=-1)

@torch.no_grad()
def embed(texts):
    tok = emb_tok(texts, padding=True, truncation=True, max_length=128, return_tensors='pt').to(DEVICE)
    return mean_pool(emb_model(**tok).last_hidden_state, tok['attention_mask']).cpu()

CORPUS = [
    ("Gen 1:1", "In the beginning God created the heaven and the earth."),
    ("Gen 4:1", "And Adam knew Eve his wife; and she conceived, and bare Cain, and said, I have gotten a man from the LORD."),
    ("Gen 4:8", "And Cain talked with Abel his brother: and it came to pass, when they were in the field, that Cain rose up against Abel his brother, and slew him."),
    ("Exod 20:13", "Thou shalt not kill."),
    ("Ps 23:1", "The LORD is my shepherd; I shall not want."),
    ("Isa 53:5", "But he was wounded for our transgressions, he was bruised for our iniquities: the chastisement of our peace was upon him; and with his stripes we are healed."),
    ("John 3:16", "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life."),
    ("John 8:44", "Ye are of your father the devil, and the lusts of your father ye will do. He was a murderer from the beginning."),
    ("Rom 5:8", "But God commendeth his love toward us, in that, while we were yet sinners, Christ died for us."),
    ("Eph 2:8", "For by grace are ye saved through faith; and that not of yourselves: it is the gift of God:"),
    ("1 John 3:12", "Not as Cain, who was of that wicked one, and slew his brother. And wherefore slew he him? Because his own works were evil, and his brother's righteous."),
    ("Strong G26", "Strong's G26 agape: love, affection or benevolence; charity, dear, love."),
]

c_embs = embed([t[1] for t in CORPUS])

EMB_QUERIES = [
    "Cain",
    "Adam and Eve's firstborn son Cain",
    "Satan is the father of Cain",
    "Satan",
    "grace",
    "G26",
    "murder killing",
    "Trinity",
    "iPhone 17 price bitcoin smartphone",
    "xyzzy qqq999",
]

q_embs = embed(EMB_QUERIES)
sims = q_embs @ c_embs.T

for qi, q in enumerate(EMB_QUERIES):
    vals, idxs = torch.topk(sims[qi], k=3)
    top3 = ", ".join(f"{CORPUS[i][0]} ({float(v):.3f})" for v, i in zip(vals, idxs))
    print(f"\nQUERY: {q!r}\n  TOP3: {top3}")
