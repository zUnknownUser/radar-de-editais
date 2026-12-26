'use strict';

// Use the same explicit projection for the editorial digest and public detail.
// The exam date is a civil date, not an instant in the API server's timezone.
const summaryColumns = `o.role_title, o.role_page, o.salary_text, o.salary_page,
  to_char(o.exam_date, 'YYYY-MM-DD') AS exam_date, o.exam_date_page`;

function withSummary({ role_title, role_page, salary_text, salary_page, exam_date, exam_date_page, ...row }) {
  const summary = {};
  if (role_title != null) summary.role = { value: role_title, page: role_page };
  if (salary_text != null) summary.salary = { value: salary_text, page: salary_page };
  if (exam_date != null) summary.examDate = { value: exam_date, page: exam_date_page };
  if (Object.keys(summary).length) row.summary = summary;
  return row;
}

module.exports = { summaryColumns, withSummary };
