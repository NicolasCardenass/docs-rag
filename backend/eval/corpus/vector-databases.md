# Vector databases

A vector database stores embeddings and finds the ones closest to a query. It is used in semantic
search, recommendation and duplicate detection.

## Exact and approximate search

Comparing the query with every stored vector is exact but slow for large collections. Approximate
nearest neighbour indexes visit only a small part of the data. The most popular one, HNSW, builds a
layered graph and walks through it towards the query. It gives up a little recall in exchange for
much faster answers, and it keeps the graph in memory.

## Similarity measures

Cosine similarity compares the direction of two vectors and ignores their length. The dot product
also takes the length into account. When all vectors are normalized, both produce the same order.

## Practical advice

Store metadata such as the author, the date and the language next to each vector, so that results
can be filtered. Vectors created by different embedding models cannot be compared: changing the
model means computing the whole collection again.

For a few thousand items, a plain array in memory is often enough and a dedicated server is not
worth its cost.
