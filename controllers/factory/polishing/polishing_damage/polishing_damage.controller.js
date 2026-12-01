import mongoose, { isValidObjectId } from 'mongoose';
import ApiResponse from '../../../../utils/ApiResponse.js';
import { StatusCodes } from '../../../../utils/constants.js';
import { dynamic_filter } from '../../../../utils/dymanicFilter.js';
import { DynamicSearch } from '../../../../utils/dynamicSearch/dynamic.js';
import catchAsync from '../../../../utils/errors/catchAsync.js';
import ApiError from '../../../../utils/errors/apiError.js';
import polishing_damage_model from '../../../../database/schema/factory/polishing/polishing_damage/polishing_damage.schema.js';
import { polishing_done_details_model } from '../../../../database/schema/factory/polishing/polishing_done/polishing_done.schema.js';
import { createFactoryPolishDamageExcel } from '../../../../config/downloadExcel/Logs/Factory/Polish/PolishDamage/index.js';
import { runConditionalHydratedPagination } from '../../../../utils/pagination/runConditionalHydratedPagination.js';

export const listing_polishing_damage = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, sortBy = 'updatedAt', sort = 'desc' } =
    req.query;

  const aggLookuppolishingDoneDetails = {
    $lookup: {
      from: 'polishing_done_details',
      localField: 'polishing_done_id',
      foreignField: '_id',
      as: 'polishing_done_details',
    },
  };
  const aggLookUpIssueForpolishingDetails = {
    $lookup: {
      from: 'issue_for_polishing_details_view',
      localField: 'polishing_done_details.issue_for_polishing_id',
      foreignField: '_id',
      as: 'issue_for_polishing_details',
    },
  };

  const aggCreatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'created_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'created_by',
    },
  };
  const aggUpdatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'updated_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'updated_by',
    },
  };
  const aggCreatedByUnwind = {
    $unwind: {
      path: '$created_by',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUpdatedByUnwind = {
    $unwind: {
      path: '$updated_by',
      preserveNullAndEmptyArrays: true,
    },
  };

  const aggUnwindpolishingDoneDetails = {
    $unwind: {
      path: '$polishing_done_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUnwindIssueForpolishingDetails = {
    $unwind: {
      path: '$issue_for_polishing_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {},
  };

  const listAggregate = [
    aggLookuppolishingDoneDetails,
    aggUnwindpolishingDoneDetails,
    aggLookUpIssueForpolishingDetails,
    aggUnwindIssueForpolishingDetails,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
  ]; // aggregation pipiline
  const optimizedResult = await runConditionalHydratedPagination({
    model: polishing_damage_model,
    req,
    joinedFieldPrefixes: [
      'polishing_done_details.',
      'issue_for_polishing_details.',
      'created_by.',
      'updated_by.',
    ],
    hydratePipelineBuilder: (pageIds) => [
      {
        $match: {
          _id: { $in: pageIds },
        },
      },
      aggLookuppolishingDoneDetails,
      aggUnwindpolishingDoneDetails,
      aggLookUpIssueForpolishingDetails,
      aggUnwindIssueForpolishingDetails,
      aggCreatedByLookup,
      aggCreatedByUnwind,
      aggUpdatedByLookup,
      aggUpdatedByUnwind,
    ],
    fallbackRunner: async ({
      pageNumber,
      pageLimit,
      sortBy: fallbackSortBy,
      sort: fallbackSort,
      matchQuery,
    }) => {
      aggMatch.$match = matchQuery;
      const aggSort = {
        $sort: {
          [fallbackSortBy]: fallbackSort === 'desc' ? -1 : 1,
        },
      };
      const aggSkip = {
        $skip: (pageNumber - 1) * pageLimit,
      };
      const aggLimit = {
        $limit: pageLimit,
      };

      const [data, totalDocument] = await Promise.all([
        polishing_damage_model
          .aggregate([...listAggregate, aggSort, aggSkip, aggLimit])
          .allowDiskUse(true),
        polishing_damage_model
          .aggregate([...listAggregate, { $count: 'totalCount' }])
          .allowDiskUse(true),
      ]);

      return {
        searchMiss: false,
        data,
        totalPages: Math.ceil((totalDocument?.[0]?.totalCount || 0) / pageLimit),
      };
    },
  });

  if (optimizedResult.searchMiss) {
    return res.status(404).json({
      statusCode: 404,
      status: false,
      data: {
        data: [],
      },
      message: 'Results Not Found',
    });
  }

  const response = new ApiResponse(
    StatusCodes.OK,
    'polishing Damage Data Fetched Successfully',
    {
      data: optimizedResult.data,
      totalPages: optimizedResult.totalPages,
    }
  );
  return res.status(StatusCodes.OK).json(response);
});

export const add_polishing_damage = catchAsync(async (req, res) => {
  const userDetails = req.userDetails;
  const { id, damage_sheets } = req.query;
  const { issued_date } = req.body;
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    if (!id) {
      throw new ApiError('ID is missing', StatusCodes.NOT_FOUND);
    }
    if (!isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.BAD_REQUEST);
    }

    if (!damage_sheets) {
      throw new ApiError('Damage Sheets are missing');
    }

    const polishing_done_details = await polishing_done_details_model
      .findById(id)
      .lean()
      .session();

    if (!polishing_done_details) {
      throw new ApiError(
        'polishing done details not found.',
        StatusCodes.NOT_FOUND
      );
    }

    if (polishing_done_details?.available_details?.no_of_sheets === 0) {
      throw new ApiError('No available sheets found.', StatusCodes.NOT_FOUND);
    }

    const damage_sqm = Number(
      (
        (damage_sheets /
          polishing_done_details?.available_details?.no_of_sheets) *
        polishing_done_details?.available_details?.sqm
      )?.toFixed(3)
    );

    const damage_amount = Number(
      ((damage_sheets / polishing_done_details?.available_details?.no_of_sheets) *
        polishing_done_details?.available_details?.amount)?.toFixed(2)
    );

    const [maxSrNo] = await polishing_damage_model.aggregate([
      {
        $group: {
          _id: null,
          max_sr_no: {
            $max: '$sr_no',
          },
        },
      },
    ]);
    const [create_damage_result] = await polishing_damage_model.create(
      [
        {
          polishing_done_id: polishing_done_details?._id,
          no_of_sheets: damage_sheets,
          sqm: damage_sqm,
          amount: damage_amount,
          sr_no: maxSrNo ? maxSrNo?.max_sr_no + 1 : 1,
          product_type: polishing_done_details?.product_type,
          series_code: polishing_done_details?.series_code,
          created_by: userDetails?._id,
          updated_by: userDetails?._id,
          issued_date: issued_date,
        },
      ],
      { session }
    );

    if (!create_damage_result) {
      throw new ApiError(
        'Failed to add damage details',
        StatusCodes.BAD_REQUEST
      );
    }

    const update_polishing_done_result =
      await polishing_done_details_model.updateOne(
        { _id: polishing_done_details?._id },
        {
          $inc: {
            'available_details.sqm': -damage_sqm,
            'available_details.no_of_sheets': -damage_sheets,
            'available_details.amount': -damage_amount,
          },
          $set: {
            updated_by: userDetails?._id,
            isEditable: false,
          },
        },
        { session }
      );

    if (update_polishing_done_result.matchedCount === 0) {
      throw new ApiError(
        'polishing done details not found.',
        StatusCodes.BAD_REQUEST
      );
    }

    if (
      !update_polishing_done_result.acknowledged ||
      update_polishing_done_result.modifiedCount === 0
    ) {
      throw new ApiError(
        'Failed to update polishing done details.',
        StatusCodes.BAD_REQUEST
      );
    }

    const response = new ApiResponse(
      StatusCodes.OK,
      'polishing Item added to damage successfully.',
      create_damage_result
    );
    await session.commitTransaction();
    return res.status(StatusCodes.OK).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const revert_damage_to_polishing_done = catchAsync(async (req, res) => {
  const userDetails = req.userDetails;

  const { id } = req.params;
  const session = await mongoose.startSession();
  try {
    if (!id) {
      throw new ApiError('ID is missing', StatusCodes.NOT_FOUND);
    }
    if (!isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.BAD_REQUEST);
    }

    await session.startTransaction();

    const polishing_damage_details = await polishing_damage_model
      .findById(id)
      .lean()
      .session(session);
    if (!polishing_damage_details) {
      throw new ApiError(
        'polishing Damage details not found',
        StatusCodes.NOT_FOUND
      );
    }

    const delete_damage_data_result = await polishing_damage_model.deleteOne(
      { _id: id },
      { session }
    );

    if (
      !delete_damage_data_result.acknowledged ||
      delete_damage_data_result.deletedCount === 0
    ) {
      throw new ApiError(
        'Failed to delete damage data',
        StatusCodes.BAD_REQUEST
      );
    }

    const update_polishing_done_item_result =
      await polishing_done_details_model.findOneAndUpdate(
        { _id: polishing_damage_details?.polishing_done_id },
        {
          $inc: {
            'available_details.no_of_sheets':
              polishing_damage_details.no_of_sheets,
            'available_details.sqm': polishing_damage_details.sqm,
            'available_details.amount': polishing_damage_details.amount,
          },
        },
        { session }
      );

    if (!update_polishing_done_item_result) {
      throw new ApiError(
        'Failed to update polishing done details',
        StatusCodes.BAD_REQUEST
      );
    }

    const is_item_editable = await polishing_done_details_model
      .findById(polishing_damage_details?.polishing_done_id)
      .lean()
      .session(session);

    if (
      is_item_editable?.no_of_sheets ===
      is_item_editable?.available_details?.no_of_sheets
    ) {
      await polishing_done_details_model.updateOne(
        { _id: is_item_editable?._id },
        {
          $set: {
            isEditable: true,
            updated_by: userDetails?._id,
          },
        },
        { session }
      );
    }

    const response = new ApiResponse(
      StatusCodes.OK,
      'Item Reverted Successfully'
    );
    await session.commitTransaction();
    return res.status(StatusCodes.OK).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});


export const download_excel_polishing_damage = catchAsync(async (req, res) => {
  const {
    page = 1,
    limit = 10,
    sortBy = 'updatedAt',
    sort = 'desc',
    search = '',
  } = req.query;
  const {
    string,
    boolean,
    numbers,
    arrayField = [],
  } = req?.body?.searchFields || {};
  const filter = req.body?.filter;

  let search_query = {};
  if (search != '' && req?.body?.searchFields) {
    const search_data = DynamicSearch(
      search,
      boolean,
      numbers,
      string,
      arrayField
    );
    if (search_data?.length == 0) {
      return res.status(404).json({
        statusCode: 404,
        status: false,
        data: {
          data: [],
        },
        message: 'Results Not Found',
      });
    }
    search_query = search_data;
  }

  const filterData = dynamic_filter(filter);

  const match_query = {
    ...filterData,
    ...search_query,
  };

  const aggLookuppolishingDoneDetails = {
    $lookup: {
      from: 'polishing_done_details',
      localField: 'polishing_done_id',
      foreignField: '_id',
      as: 'polishing_done_details',
    },
  };
  const aggLookUpIssueForpolishingDetails = {
    $lookup: {
      from: 'issue_for_polishing_details_view',
      localField: 'polishing_done_details.issue_for_polishing_id',
      foreignField: '_id',
      as: 'issue_for_polishing_details',
    },
  };

  const aggCreatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'created_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'created_by',
    },
  };
  const aggUpdatedByLookup = {
    $lookup: {
      from: 'users',
      localField: 'updated_by',
      foreignField: '_id',
      pipeline: [
        {
          $project: {
            user_name: 1,
            user_type: 1,
            dept_name: 1,
            first_name: 1,
            last_name: 1,
            email_id: 1,
            mobile_no: 1,
          },
        },
      ],
      as: 'updated_by',
    },
  };
  const aggCreatedByUnwind = {
    $unwind: {
      path: '$created_by',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUpdatedByUnwind = {
    $unwind: {
      path: '$updated_by',
      preserveNullAndEmptyArrays: true,
    },
  };

  const aggUnwindpolishingDoneDetails = {
    $unwind: {
      path: '$polishing_done_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggUnwindIssueForpolishingDetails = {
    $unwind: {
      path: '$issue_for_polishing_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggLookupPressingConsumed = {
    $lookup: {
      from: 'pressing_done_consumed_items_details',
      localField: 'issue_for_polishing_details.pressing_details._id',
      foreignField: 'pressing_done_details_id',
      as: '_pressing_consumed_fallback',
    },
  };
  const aggMergePressingConsumed = {
    $addFields: {
      'issue_for_polishing_details.pressing_done_consumed_items_details': {
        $cond: {
          if: {
            $gt: [
              {
                $size: {
                  $ifNull: [
                    '$issue_for_polishing_details.pressing_done_consumed_items_details',
                    [],
                  ],
                },
              },
              0,
            ],
          },
          then:
            '$issue_for_polishing_details.pressing_done_consumed_items_details',
          else: '$_pressing_consumed_fallback',
        },
      },
    },
  };
  const aggProjectPressingConsumed = {
    $project: { _pressing_consumed_fallback: 0 },
  };
  const aggLookupPolishingHistory = {
    $lookup: {
      from: 'polishing_history_details',
      let: { polishingDoneId: '$polishing_done_details._id' },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ['$issued_item_id', '$$polishingDoneId'] },
          },
        },
        { $sort: { updatedAt: -1, _id: -1 } },
        { $limit: 1 },
      ],
      as: 'polishing_history_details',
    },
  };
  const aggUnwindPolishingHistory = {
    $unwind: {
      path: '$polishing_history_details',
      preserveNullAndEmptyArrays: true,
    },
  };
  const aggMatch = {
    $match: {
      ...match_query,
    },
  };
  const aggSort = {
    $sort: {
      [sortBy]: sort === 'desc' ? -1 : 1,
    },
  };
  const aggSkip = {
    $skip: (parseInt(page) - 1) * parseInt(limit),
  };
  const aggLimit = {
    $limit: parseInt(limit),
  };

  const listAggregate = [
    aggLookuppolishingDoneDetails,
    aggUnwindpolishingDoneDetails,
    aggLookUpIssueForpolishingDetails,
    aggUnwindIssueForpolishingDetails,
    aggLookupPressingConsumed,
    aggMergePressingConsumed,
    aggProjectPressingConsumed,
    aggLookupPolishingHistory,
    aggUnwindPolishingHistory,
    aggCreatedByLookup,
    aggCreatedByUnwind,
    aggUpdatedByLookup,
    aggUpdatedByUnwind,
    aggMatch,
    // aggSort,
    // aggSkip,
    // aggLimit,
  ]; // aggregation pipiline

  const polishing_damage_list =
    await polishing_damage_model.aggregate(listAggregate).allowDiskUse(true);

  await createFactoryPolishDamageExcel(polishing_damage_list, req, res);

});
