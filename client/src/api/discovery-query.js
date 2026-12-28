// Sails sends socket data as req.body, even for GET. These endpoints use req.query.
export default function discoveryQuery(path, query) {
  const search = new URLSearchParams(query).toString();
  return search ? `${path}?${search}` : path;
}
