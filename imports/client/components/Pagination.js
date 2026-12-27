import React from 'react';
import ReactPaginate from 'react-paginate';
import PropTypes from 'prop-types';
import './Pagination.scss';

function Pagination({
	forcePage, // used if page does not refresh on update and we have more than one instance of pagination
	handlePageClick,
	initialPage,
	pageCount,
}) {
	return (
		<div className="paginate">
			<ReactPaginate
				initialPage={forcePage === undefined ? initialPage : undefined}
				disableInitialCallback
				previousLabel="previous"
				nextLabel="next"
				breakLabel="..."
				breakClassName="break-me"
				forcePage={forcePage}
				pageCount={pageCount}
				marginPagesDisplayed={2}
				pageRangeDisplayed={5}
				onPageChange={handlePageClick}
				containerClassName="pagination"
				subContainerClassName="pages pagination"
				pageClassName="page"
				pageLinkClassName="paginate-link"
				activeClassName="active"
			/>
		</div>
	);
}

Pagination.propTypes = {
	'forcePage': PropTypes.number,
	'handlePageClick': PropTypes.func.isRequired,
	'pageCount': PropTypes.number.isRequired,
	'initialPage': PropTypes.number.isRequired,
};

export default Pagination;
