// Preview lists for pattern and user listing pages

import React, { PureComponent } from 'react';
import { connect } from 'react-redux';
import PropTypes from 'prop-types';

import Pagination from './Pagination';
import { changePage, setItemsPerPage } from '../modules/page';
import { ALLOWED_ITEMS_PER_PAGE } from '../../modules/parameters';
import './PaginatedList.scss';

class PaginatedList extends PureComponent {
	componentDidMount() {
		this.correctPage();
	}

	componentDidUpdate() {
		this.correctPage();
	}

	correctPage() {
		const {
			currentPageNumber,
			dispatch,
			history,
			invalidPage,
			itemCountReady = true,
			itemCount,
			itemsPerPage,
		} = this.props;
		if (invalidPage) {
			dispatch(changePage(0, history, { replace: true }));
			return;
		}
		if (!itemCountReady || !Number.isFinite(currentPageNumber)) {
			return;
		}

		const lastPage = Math.max(1, Math.ceil(itemCount / itemsPerPage));
		const validPage = Math.max(1, Math.min(currentPageNumber, lastPage));

		if (validPage !== currentPageNumber) {
			dispatch(changePage(validPage - 1, history, { replace: true }));
		}
	}

	handleChangeItemPerPage = (event) => {
		const { dispatch } = this.props;

		dispatch(setItemsPerPage(parseInt(event.target.value, 10)));
	};

	handlePageClick = (data) => {
		const {
			dispatch,
			history,
		} = this.props;

		dispatch(changePage(data.selected, history));
	}

	render() {
		const {
			children,
			currentPageNumber,
			itemCountReady = true,
			itemCount,
			itemsPerPage,
			resultCountLabel,
			useForcePage,
		} = this.props;

		const itemsPerPageSelect = (
			<div className="select-items-per-page">
				Items per page:&nbsp;
				<select
					className="form-control"
					onChange={this.handleChangeItemPerPage}
					value={itemsPerPage}
				>
					{ALLOWED_ITEMS_PER_PAGE.map((value) => (
						<option
							key={`items-${value}`}
							label={value}
							value={value}
						>
							{value}
						</option>
					))}
				</select>
			</div>
		);

		const pageCount = Math.ceil(itemCount / itemsPerPage);
		const initialPage = Math.max(0, Math.min(currentPageNumber - 1, pageCount - 1));

		const pagination = itemCountReady && itemCount > itemsPerPage ? (
			<Pagination
				forcePage={useForcePage ? initialPage : undefined}
				handlePageClick={this.handlePageClick}
				initialPage={initialPage}
				pageCount={pageCount}
			/>
		) : '';

		return (
			<div className="item-list">
				{resultCountLabel && itemCountReady && (
					<div className="result-count text-muted" role="status">
						{itemCount === 0
							? `No ${resultCountLabel}s found`
							: `${itemCount} ${resultCountLabel}${itemCount === 1 ? '' : 's'} found`}
					</div>
				)}
				{itemsPerPageSelect}
				{pagination}
				{children}
				{pagination}
			</div>
		);
	}
}

PaginatedList.propTypes = {
	'children': PropTypes.oneOfType([
		PropTypes.element,
		PropTypes.arrayOf(PropTypes.element),
		PropTypes.node,
	]),
	'currentPageNumber': PropTypes.number,
	'dispatch': PropTypes.func.isRequired,
	'history': PropTypes.objectOf(PropTypes.any).isRequired,
	'itemCount': PropTypes.number.isRequired,
	'invalidPage': PropTypes.bool,
	'itemCountReady': PropTypes.bool,
	'itemsPerPage': PropTypes.number.isRequired,
	'resultCountLabel': PropTypes.string,
	'useForcePage': PropTypes.bool,
};

function mapStateToProps(state) {
	return {
		'itemsPerPage': state.page.itemsPerPage,
	};
}

export default connect(mapStateToProps)(PaginatedList);
