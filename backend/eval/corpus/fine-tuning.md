# Fine-tuning language models

Fine-tuning continues the training of an existing model on examples of a specific task. It is good
at teaching a style, a format or a narrow skill. It is a poor way of adding facts that change
often, because every update requires another training run.

## Data

A few hundred careful examples are usually better than thousands of noisy ones. Part of them must
be kept aside for validation. If the training loss keeps falling while the validation loss rises,
the model is memorising the examples instead of learning from them.

## Cheaper methods

Updating every weight needs a lot of memory. LoRA freezes the original weights and trains small
additional matrices, which can be stored in a file of a few megabytes and swapped at run time.
Quantization reduces the memory further by using numbers with fewer bits.

## Risks

A model trained for one task may get worse at others, a problem called catastrophic forgetting.
Private data included in the examples may also appear later in the answers, so it should be removed
before training.
